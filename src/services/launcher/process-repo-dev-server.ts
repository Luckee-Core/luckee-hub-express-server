import fs from 'fs';

import type { HubProjectRepoRole, ProjectRegistryRepoEntry } from '../projects/types';
import { resolveRepoEnvDir } from '../../utils/express-env/resolve-repo-env-dir';
import { getHubRoot, resolveProjectContext } from '../../utils/express-env/resolve-project-for-env';
import { openInChrome } from '../../utils/launcher';
import { isNextDevServerAsync } from '../../utils/projects/probe-project-live-async';
import {
  killPortListenersOwnedByDirAsync,
  waitForPortReleaseAsync,
} from '../../utils/projects/port-probes-async';
import { getPreferredApiPort } from '../../utils/projects/resolve-project-ports';
import { buildRepoPtyCommand, spawnProjectPty } from '../terminals/spawn-project-pty';
import {
  killSession,
  listSessionRecords,
  waitForSessionStop,
} from '../terminals/session-registry';
import type { TerminalSessionInfo } from '../terminals/types';

/** Repo roles the project Run and Storage controls do not start; each gets its own Start / Stop. */
export const STANDALONE_REPO_ROLES: HubProjectRepoRole[] = [
  'console',
  'dispatcher',
  'dispatcher-web',
  'mobile',
];

type ResolvedRepo = {
  projectName: string;
  repo: ProjectRegistryRepoEntry;
  dir: string;
  port: number;
  merged: NonNullable<NonNullable<Awaited<ReturnType<typeof resolveProjectContext>>>['merged']>;
};

const resolveRepo = async (
  projectId: string,
  repoName: string,
): Promise<ResolvedRepo | { error: string; status: 400 }> => {
  const ctx = await resolveProjectContext(projectId, getHubRoot());
  if (!ctx?.merged) {
    return { error: 'Project not found or not set up', status: 400 };
  }
  const repo = ctx.entry.repos.find((candidate) => candidate.repoName === repoName);
  if (!repo || !STANDALONE_REPO_ROLES.includes(repo.role)) {
    return { error: `${repoName} is not a console, dispatcher or mobile repo of this project`, status: 400 };
  }
  const dir = resolveRepoEnvDir(ctx.entry, ctx.merged, ctx.luckeeParent, repo.role, repoName);
  if (!dir || !fs.existsSync(dir)) {
    return { error: `${repoName} is not cloned — run Setup first`, status: 400 };
  }
  const port = repo.repoType === 'nextjs' ? repo.defaultWebPortStart : repo.defaultApiPort;
  if (!port) {
    return { error: `${repoName} has no port in the registry`, status: 400 };
  }
  return { projectName: ctx.entry.name, repo, dir, port, merged: ctx.merged };
};

const OPEN_CHROME_WAIT_SECONDS = 120;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Background: wait until the Next.js repo answers on its port, then open it in Chrome, like
 * Run does for the project's Web app. Gives up when the terminal exits or after two minutes.
 */
const openInChromeWhenReady = async (sessionId: string, port: number): Promise<void> => {
  for (let i = 0; i < OPEN_CHROME_WAIT_SECONDS; i += 1) {
    if (!listSessionRecords().some((record) => record.sessionId === sessionId)) {
      console.warn('⚠️ [launcher.processRunRepoDevServer] Terminal exited before the server was ready', {
        sessionId,
      });
      return;
    }
    if (await isNextDevServerAsync(port)) {
      openInChrome(`http://localhost:${port}`);
      return;
    }
    await sleep(1000);
  }
  console.warn('⚠️ [launcher.processRunRepoDevServer] Server not ready; Chrome not opened', { sessionId, port });
};

const repoSessions = (projectId: string, repoName: string) =>
  listSessionRecords().filter(
    (record) => record.projectId === projectId && record.role === 'repo' && record.repoName === repoName,
  );

/**
 * Start one console / dispatcher / dispatcher-web / mobile repo's `npm run dev` in a hub terminal.
 * Next.js repos (console, dispatcher-web) open in Chrome once they answer.
 */
export const processRunRepoDevServer = async (
  projectId: string,
  repoName: string,
): Promise<{ sessions: TerminalSessionInfo[] } | { error: string; status: 400 }> => {
  console.log('🚀 [launcher.processRunRepoDevServer] Starting repo', { projectId, repoName });
  const resolved = await resolveRepo(projectId, repoName);
  if ('error' in resolved) {
    return resolved;
  }
  if (!fs.existsSync(`${resolved.dir}/node_modules`)) {
    return { error: `${repoName} dependencies are not installed — run Setup first`, status: 400 };
  }
  if (repoSessions(projectId, repoName).length > 0) {
    console.log('✅ [launcher.processRunRepoDevServer] Already running', { projectId, repoName });
    return { sessions: [] };
  }

  const session = spawnProjectPty({
    projectId,
    role: 'repo',
    repoName,
    label: `${resolved.projectName} / ${repoName}`,
    command: buildRepoPtyCommand(
      resolved.merged,
      resolved.dir,
      repoName,
      resolved.port,
      resolved.repo.repoType === 'nextjs',
      resolved.repo.role === 'console' && resolved.merged.expressDir
        ? `http://localhost:${getPreferredApiPort(projectId, resolved.merged.apiPort)}`
        : undefined,
    ),
    cwd: resolved.dir,
    port: resolved.port,
  });
  if (resolved.repo.repoType === 'nextjs') {
    void openInChromeWhenReady(session.sessionId, resolved.port);
  }
  console.log('✅ [launcher.processRunRepoDevServer] PTY spawned', {
    projectId,
    repoName,
    sessionId: session.sessionId,
    port: resolved.port,
  });
  return { sessions: [session] };
};

/**
 * Stop one standalone repo: its hub terminals, then anything from that repo still on its port.
 */
export const processCloseRepoDevServer = async (
  projectId: string,
  repoName: string,
): Promise<{ message: string } | { error: string; status: 400 }> => {
  console.log('🚀 [launcher.processCloseRepoDevServer] Stopping repo', { projectId, repoName });
  const resolved = await resolveRepo(projectId, repoName);
  if ('error' in resolved) {
    return resolved;
  }

  const sessionIds = repoSessions(projectId, repoName).map((record) => record.sessionId);
  for (const sessionId of sessionIds) {
    killSession(sessionId, true);
  }
  await Promise.all(sessionIds.map(waitForSessionStop));

  const killedListenerCount = await killPortListenersOwnedByDirAsync(resolved.port, resolved.dir);
  if (killedListenerCount > 0 || sessionIds.length > 0) {
    await waitForPortReleaseAsync(resolved.port);
  }
  if (sessionIds.length === 0 && killedListenerCount === 0) {
    return { error: `${repoName} is not running`, status: 400 };
  }

  console.log('✅ [launcher.processCloseRepoDevServer] Stopped', {
    projectId,
    repoName,
    sessionIds,
    killedListenerCount,
  });
  return { message: `Stopped ${repoName}` };
};
