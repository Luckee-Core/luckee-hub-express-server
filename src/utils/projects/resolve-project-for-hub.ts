import path from 'path';

import type { HubLocalConfig, MergedProjectConfig, ProjectRegistryEntry } from '../../services/projects/types';
import { findProjectById } from './find-project-by-id';
import { getHubRoot } from './get-hub-root';
import { loadProjectCatalog } from './load-project-catalog';
import { mergeProjectConfig } from './merge-project-config';
import { readLocalConfig } from './read-local-config';

export type ResolvedProjectForHub = {
  entry: ProjectRegistryEntry;
  localConfig: HubLocalConfig;
  merged: MergedProjectConfig | null;
};

/**
 * Load catalog from Code Control and resolve one project by id or legacy kebab slug.
 */
export const resolveProjectForHub = async (
  projectId: string,
  hubRoot?: string,
): Promise<ResolvedProjectForHub | null> => {
  const root = hubRoot ?? getHubRoot();
  const { entries } = await loadProjectCatalog(root);
  const entry = findProjectById(entries, projectId);
  if (!entry) {
    return null;
  }
  const localConfig = readLocalConfig(root);
  const merged = mergeProjectConfig(entry, localConfig);
  return { entry, localConfig, merged };
};