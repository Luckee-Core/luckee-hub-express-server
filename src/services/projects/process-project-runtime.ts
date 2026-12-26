import path from 'path';

import {
  loadProjectCatalog,
  findProjectById,
  resolveProjectLocalEntry,
  readLocalConfig,
} from '../../utils/projects';
import { buildProjectCardLive } from './process-list-projects';
import type { HubProject } from './types';

/**
 * Live port probe for a single project (API / web / storage running).
 * Lets the UI show each project as soon as its probe finishes instead of waiting for all.
 * Uses the saved catalog, which the project list refreshes on page load: asking Code Control here took
 * about 6 s per project and filled every browser connection for 40 s.
 */
export const processProjectRuntime = async (projectId: string): Promise<HubProject | null> => {
  const hubRoot = path.resolve(__dirname, '../../..');
  const saved = await loadProjectCatalog(hubRoot, { preferCache: true });
  const entry =
    findProjectById(saved.entries, projectId) ??
    findProjectById((await loadProjectCatalog(hubRoot)).entries, projectId);
  if (!entry) {
    console.warn('⚠️ [projects.processProjectRuntime] Project not in Code Control', { projectId });
    return null;
  }

  const startedAt = Date.now();
  const localConfig = readLocalConfig(hubRoot);
  const card = await buildProjectCardLive(entry, resolveProjectLocalEntry(localConfig, entry));
  console.log('🔍 [projects.processProjectRuntime] Probed project', {
    projectId,
    hookStatus: card.hookStatus,
    webUrl: card.webUrl ?? null,
    storageRunning: card.storageRunning ?? null,
    durationMs: Date.now() - startedAt,
  });
  return card;
};
