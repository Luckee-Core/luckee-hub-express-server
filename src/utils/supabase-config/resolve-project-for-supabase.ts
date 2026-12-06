import path from 'path';

import { resolveProjectForHub } from '../projects';
import type { SupabaseConfig } from '../../services/supabase-config/types';
import type { MergedProjectConfig, ProjectRegistryEntry } from '../../services/projects/types';

export type ResolvedProjectForSupabase = {
  entry: ProjectRegistryEntry;
  merged: MergedProjectConfig;
  supabase: SupabaseConfig;
};

/**
 * Resolve project registry entry and merged config for Supabase env operations.
 */
export const resolveProjectForSupabase = async (
  projectId: string,
  hubRoot: string,
): Promise<ResolvedProjectForSupabase | null> => {
  const resolved = await resolveProjectForHub(projectId, hubRoot);
  if (!resolved?.entry.supabase || !resolved.merged?.expressDir) {
    return null;
  }
  return {
    entry: resolved.entry,
    merged: resolved.merged,
    supabase: resolved.entry.supabase,
  };
};

/**
 * Default hub-express root for Supabase config operations.
 */
export const getHubRoot = (): string => path.resolve(__dirname, '../../..');
