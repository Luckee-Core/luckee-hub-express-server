import path from 'path';

import { resolveProjectForHub } from '../projects';
import type { ProjectRegistryEntry, MergedProjectConfig } from '../../services/projects/types';

export type ResolvedProjectContext = {
  entry: ProjectRegistryEntry;
  merged: MergedProjectConfig | null;
  luckeeParent?: string;
};

/**
 * Resolve registry entry and merged local config for env operations.
 */
export const resolveProjectContext = async (
  projectId: string,
  hubRoot: string,
): Promise<ResolvedProjectContext | null> => {
  const resolved = await resolveProjectForHub(projectId, hubRoot);
  if (!resolved) {
    return null;
  }
  const luckeeParent =
    resolved.localConfig.luckeeParent ?? resolved.localConfig.workspaceParent;
  const merged = luckeeParent ? resolved.merged : null;
  return { entry: resolved.entry, merged, luckeeParent };
};

export const getHubRoot = (): string => path.resolve(__dirname, '../../..');
