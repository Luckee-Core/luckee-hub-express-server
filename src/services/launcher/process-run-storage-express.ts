import {
  apiDepsInstalled,
  processAllocatePorts,
  projectHasStorageExpressRepo,
  resolveProjectForHub,
} from '../../utils/projects';
import { getHubRoot } from '../../utils/projects/get-hub-root';
import { writeHubPortToEnv } from '../../utils/projects/write-hub-port-to-env';
import {
  buildStorageExpressPtyCommand,
  spawnProjectPty,
} from '../terminals/spawn-project-pty';
import {
  clearSuppressedStorageExpressRole,
  hasProjectRole,
} from '../terminals/session-registry';
import type { TerminalSessionInfo } from '../terminals/types';
import { waitForStorageStart } from './wait-for-storage-start';

export type RunStorageExpressResult = {
  sessions: TerminalSessionInfo[];
  /** True when a Storage terminal was already open, so nothing was started. */
  alreadyRunning: boolean;
  /** True when Storage did not listen within the wait (it may still come up). */
  stillStarting: boolean;
};

/**
 * Start Storage Express dev server in an embedded terminal, then wait until it listens. Reports
 * `alreadyRunning` when a Storage terminal is open, and an error with the terminal's last lines
 * when the command exits before listening (e.g. `git pull --ff-only` fails on a branch with no
 * upstream), instead of reporting success for a terminal that has already closed.
 */
export const processRunStorageExpress = async (
  projectId: string,
): Promise<RunStorageExpressResult | { error: string; status: 400 | 500 }> => {
  console.log('🚀 [launcher.processRunStorageExpress] Starting storage', { projectId });

  const hubRoot = getHubRoot();
  const resolved = await resolveProjectForHub(projectId, hubRoot);
  if (!resolved?.merged || !projectHasStorageExpressRepo(resolved.entry)) {
    return { error: 'Project has no Storage Express repo', status: 400 };
  }

  const merged = resolved.merged;
  if (!merged.storageExpressDir) {
    return { error: 'Storage Express path not configured — run Setup first', status: 400 };
  }

  if (!apiDepsInstalled(merged.storageExpressDir)) {
    return { error: 'Storage Express dependencies not installed', status: 400 };
  }

  const canonicalProjectId = resolved.entry.id;
  if (hasProjectRole(canonicalProjectId, 'storage-express')) {
    return { sessions: [], alreadyRunning: true, stillStarting: false };
  }

  const { storagePort } = await processAllocatePorts({
    merged,
    roles: ['storage'],
    hubRoot,
  });

  clearSuppressedStorageExpressRole(canonicalProjectId);
  // Hub owns ports (ADR 039): the repo's .env must agree with the port Hub exports.
  writeHubPortToEnv(merged.storageExpressDir, storagePort);

  const session = spawnProjectPty({
    projectId: canonicalProjectId,
    role: 'storage-express',
    label: `${resolved.entry.name} Storage`,
    command: buildStorageExpressPtyCommand(merged, storagePort),
    cwd: merged.storageExpressDir,
    port: storagePort,
    kind: 'dev',
  });

  const outcome = await waitForStorageStart(session.sessionId, storagePort, merged.storageExpressDir);
  if (outcome.state === 'exited') {
    console.error('❌ [launcher.processRunStorageExpress] Storage exited before listening', { projectId, outputTail: outcome.outputTail });
    return {
      error: `Storage stopped before it started listening on :${storagePort}.${outcome.outputTail ? `\n${outcome.outputTail}` : ''}`,
      status: 500,
    };
  }

  console.log('✅ [launcher.processRunStorageExpress] Storage started', { projectId, state: outcome.state, storagePort });
  return { sessions: [session], alreadyRunning: false, stillStarting: outcome.state === 'starting' };
};