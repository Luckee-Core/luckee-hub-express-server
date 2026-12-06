import {
  apiDepsInstalled,
  processAllocatePorts,
  projectHasStorageExpressRepo,
  resolveProjectForHub,
} from '../../utils/projects';
import { getHubRoot } from '../../utils/projects/get-hub-root';
import {
  buildStorageExpressPtyCommand,
  spawnProjectPty,
} from '../terminals/spawn-project-pty';
import {
  clearSuppressedStorageExpressRole,
  hasProjectRole,
} from '../terminals/session-registry';
import type { TerminalSessionInfo } from '../terminals/types';

export type RunStorageExpressResult = {
  sessions: TerminalSessionInfo[];
};

/**
 * Start Storage Express dev server in an embedded terminal (detail action only).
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
    return { sessions: [] };
  }

  const { storagePort } = await processAllocatePorts({
    merged,
    roles: ['storage'],
    hubRoot,
  });

  clearSuppressedStorageExpressRole(canonicalProjectId);

  const session = spawnProjectPty({
    projectId: canonicalProjectId,
    role: 'storage-express',
    label: `${resolved.entry.name} Storage`,
    command: buildStorageExpressPtyCommand(merged, storagePort),
    cwd: merged.storageExpressDir,
    port: storagePort,
    kind: 'dev',
  });

  return { sessions: [session] };
};