import {
  runTargetsInclude,
  type ProjectRunTarget,
} from '../launcher/run-project-targets';
import type { MergedProjectConfig, ProjectRegistryEntry } from '../projects/types';
import { projectHasExpressRepo, projectHasNextjsRepo } from '../../utils/projects';
import {
  findOwnedNextPortAsync,
  killPortListenersOwnedByDirAsync,
  waitForPortReleaseAsync,
} from '../../utils/projects/port-probes-async';
import { killSession, listSessionRecords, waitForSessionStop } from './session-registry';
import type { TerminalRole } from './types';

/** Kills a role's sessions and waits until their whole process trees have exited. */
const killProjectSessionsForRole = async (projectId: string, role: TerminalRole): Promise<void> => {
  const killed: string[] = [];
  for (const record of listSessionRecords()) {
    if (record.projectId === projectId && record.role === role) {
      killSession(record.sessionId, true);
      killed.push(record.sessionId);
    }
  }
  await Promise.all(killed.map(waitForSessionStop));
};

/**
 * Tear down hub PTYs and project-owned API/web listeners so Run can start fresh dev servers.
 * Non-blocking: async snapshot + process.kill + awaited port release (ADR 037).
 */
export const stopProjectDevServersForRun = async (
  projectId: string,
  entry: ProjectRegistryEntry,
  merged: MergedProjectConfig,
  targets: ProjectRunTarget[],
): Promise<void> => {
  console.log('🚀 [terminals.stopProjectDevServersForRun] Stopping existing dev servers', {
    projectId,
    targets,
  });

  if (runTargetsInclude(targets, 'express')) {
    await killProjectSessionsForRole(projectId, 'express');
  }
  if (runTargetsInclude(targets, 'web')) {
    await killProjectSessionsForRole(projectId, 'web');
  }

  if (
    runTargetsInclude(targets, 'express') &&
    projectHasExpressRepo(entry) &&
    merged.expressDir &&
    merged.apiPort > 0
  ) {
    await killPortListenersOwnedByDirAsync(merged.apiPort, merged.expressDir);
    await waitForPortReleaseAsync(merged.apiPort);
  }

  if (runTargetsInclude(targets, 'web') && projectHasNextjsRepo(entry) && merged.webDir) {
    const webPort = await findOwnedNextPortAsync(merged.webDir);
    if (webPort) {
      await killPortListenersOwnedByDirAsync(webPort, merged.webDir);
      await waitForPortReleaseAsync(webPort);
    }
  }

  console.log('✅ [terminals.stopProjectDevServersForRun] Stop complete', { projectId });
};
