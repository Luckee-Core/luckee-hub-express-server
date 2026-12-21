import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';

import { apiDepsInstalled } from '../../utils/projects';
import { getHubRoot } from '../../utils/projects/get-hub-root';
import { cwdUnderDir } from '../../utils/projects/listener-snapshot';
import { freshSnapshot, waitForPortReleaseAsync } from '../../utils/projects/port-probes-async';
import { terminateProcessGroup } from '../../utils/terminals/terminate-process-group';
import type { ProjectRunTarget } from '../launcher/run-project-targets';
import { processRunEmbedded } from './process-run-embedded';
import { killSession, listSessionRecords, waitForSessionStop } from './session-registry';
import type { TerminalRole } from './types';

const execFileAsync = promisify(execFile);

/** Set HUB_AUTO_RESTART_UNLOGGED=0 to turn this off and get the old "press Run once" tab back. */
const isEnabled = (): boolean => process.env.HUB_AUTO_RESTART_UNLOGGED !== '0';

/** Pause between restarts so a hub reload does not restart every project at once. */
const GAP_MS = 3000;
const PORT_RELEASE_MS = 10000;

export type UnloggedServer = {
  projectId: string;
  role: Extract<TerminalRole, 'express' | 'web' | 'storage-express'>;
  port: number;
  /** The project's repo dir for this role. Every process stopped must run inside it. */
  ownerDir: string;
};

export type RestartVerdict = { safe: true; groups: number[] } | { safe: false; reason: string };

const ROLE_TARGET: Record<UnloggedServer['role'], ProjectRunTarget> = {
  express: 'express',
  web: 'web',
  'storage-express': 'storage',
};

/** Each server is tried at most once per hub process, so a failed restart never loops. */
const attempted = new Set<string>();
let queue: Promise<void> = Promise.resolve();

const keyOf = (server: UnloggedServer): string => `${server.projectId}:${server.role}`;

const readPgid = async (pid: number): Promise<number | null> => {
  try {
    const { stdout } = await execFileAsync('ps', ['-o', 'pgid=', '-p', String(pid)]);
    const pgid = Number(stdout.trim());
    return Number.isInteger(pgid) && pgid > 1 ? pgid : null;
  } catch {
    return null;
  }
};

const listGroupPids = async (pgid: number): Promise<number[]> => {
  const { stdout } = await execFileAsync('ps', ['-A', '-o', 'pid=,pgid=']);
  return stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter(([pid, group]) => group === pgid && Number.isInteger(pid))
    .map(([pid]) => pid);
};

const readCwds = async (pids: number[]): Promise<Map<number, string>> => {
  const cwds = new Map<number, string>();
  let raw = '';
  try {
    ({ stdout: raw } = await execFileAsync('lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-F', 'pn']));
  } catch (error: unknown) {
    raw = (error as { stdout?: string }).stdout ?? '';
  }
  let current = 0;
  for (const line of raw.split('\n')) {
    if (line.startsWith('p')) current = Number(line.slice(1));
    else if (line.startsWith('n') && current) cwds.set(current, line.slice(1));
  }
  return cwds;
};

const depsInstalled = (server: UnloggedServer): boolean =>
  server.role === 'web'
    ? fs.existsSync(`${server.ownerDir}/node_modules`)
    : apiDepsInstalled(server.ownerDir);

/**
 * Safety check before the hub stops a server it did not start. Safe only when:
 * - it is not the hub itself,
 * - its dependencies are installed (so the restart can come back up),
 * - every process listening on the port runs inside the project's repo dir,
 * - every process in those process groups also runs inside that dir (nothing unrelated is stopped),
 * - none of those groups is the hub's own.
 */
export const checkUnloggedServerRestart = async (server: UnloggedServer): Promise<RestartVerdict> => {
  if (!isEnabled()) return { safe: false, reason: 'auto-restart is turned off (HUB_AUTO_RESTART_UNLOGGED=0)' };
  // The hub's express server and its Next.js app share this parent folder.
  const hubRoot = path.dirname(getHubRoot());
  if (cwdUnderDir(server.ownerDir, hubRoot) || cwdUnderDir(hubRoot, server.ownerDir)) {
    return { safe: false, reason: 'it is part of the hub itself' };
  }
  if (!depsInstalled(server)) return { safe: false, reason: 'its dependencies are not installed' };

  const listeners = (await freshSnapshot()).listenersByPort.get(server.port) ?? [];
  if (listeners.length === 0) return { safe: false, reason: 'nothing is listening on the port any more' };
  if (listeners.some((l) => !l.cwd || !cwdUnderDir(l.cwd, server.ownerDir))) {
    return { safe: false, reason: `something outside ${server.ownerDir} also listens on :${server.port}` };
  }

  const hubPgid = await readPgid(process.pid);
  const groups = new Set<number>();
  for (const listener of listeners) {
    if (listener.pid === process.pid || listener.pid === process.ppid) {
      return { safe: false, reason: 'it is the hub process' };
    }
    const pgid = await readPgid(listener.pid);
    if (!pgid) return { safe: false, reason: `could not read the process group of pid ${listener.pid}` };
    if (pgid === hubPgid) return { safe: false, reason: 'it shares a process group with the hub' };
    groups.add(pgid);
  }

  for (const pgid of groups) {
    const pids = await listGroupPids(pgid);
    const cwds = await readCwds(pids);
    const outside = pids.filter((pid) => {
      const cwd = cwds.get(pid);
      return !cwd || !cwdUnderDir(cwd, server.ownerDir);
    });
    if (outside.length > 0) {
      return {
        safe: false,
        reason: `its process group includes processes outside ${server.ownerDir} (pids ${outside.join(', ')})`,
      };
    }
  }

  return { safe: true, groups: [...groups] };
};

const restartOne = async (server: UnloggedServer): Promise<void> => {
  const label = `${server.projectId} ${server.role} :${server.port}`;
  // Check again: things may have changed while this waited in the queue.
  const verdict = await checkUnloggedServerRestart(server);
  if (!verdict.safe) {
    console.log(`⚠️ [terminals.autoRestartUnlogged] Skipped ${label}: ${verdict.reason}`);
    return;
  }

  console.log(`🚀 [terminals.autoRestartUnlogged] Restarting ${label} so its output is logged`);

  const statusTabs = listSessionRecords().filter(
    (r) => r.projectId === server.projectId && r.role === server.role && r.kind === 'status',
  );
  for (const record of statusTabs) killSession(record.sessionId, false);
  await Promise.all(statusTabs.map((r) => waitForSessionStop(r.sessionId)));

  await Promise.all(verdict.groups.map((pgid) => terminateProcessGroup(pgid, label)));
  if (!(await waitForPortReleaseAsync(server.port, PORT_RELEASE_MS))) {
    console.error(`❌ [terminals.autoRestartUnlogged] :${server.port} still busy after stopping ${label}; not starting`);
    return;
  }

  const result = await processRunEmbedded(server.projectId, {
    targets: [ROLE_TARGET[server.role]],
    openChrome: false,
  });
  if (!result) {
    console.error(`❌ [terminals.autoRestartUnlogged] Run could not start ${label}`);
    return;
  }
  console.log(`✅ [terminals.autoRestartUnlogged] Restarted ${label}`, { jobId: result.jobId });
};

/** True when this server has not been tried yet in this hub process. */
export const canQueueUnloggedRestart = (server: UnloggedServer): boolean =>
  isEnabled() && !attempted.has(keyOf(server));

/**
 * Queue a restart through the normal Run path so the server's output goes to its dev log.
 * Restarts run one at a time. Returns false when this server was already tried.
 */
export const queueUnloggedServerRestart = (server: UnloggedServer): boolean => {
  if (!canQueueUnloggedRestart(server)) return false;
  attempted.add(keyOf(server));
  queue = queue
    .then(() => restartOne(server))
    .catch((error: unknown) => {
      console.error('❌ [terminals.autoRestartUnlogged] Restart failed', { server, error });
    })
    .then(() => new Promise<void>((resolve) => setTimeout(resolve, GAP_MS)));
  return true;
};
