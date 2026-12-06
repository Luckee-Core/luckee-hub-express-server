import fs from 'fs';
import path from 'path';

import type { ProjectRegistryEntry } from '../../services/projects/types';

type ProjectCatalogCacheFile = {
  cachedAt: string;
  entries: ProjectRegistryEntry[];
  warningsByProjectId: Record<string, string[]>;
};

const CACHE_FILE = 'data/project-catalog.cache.json';

/**
 * Read the last successful Code Control catalog snapshot (machine-local).
 */
export const readProjectCatalogCache = (
  hubRoot: string,
): { entries: ProjectRegistryEntry[]; warningsByProjectId: Record<string, string[]> } | null => {
  const filePath = path.join(hubRoot, CACHE_FILE);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as ProjectCatalogCacheFile;
    if (!Array.isArray(parsed.entries)) {
      return null;
    }
    return {
      entries: parsed.entries,
      warningsByProjectId: parsed.warningsByProjectId ?? {},
    };
  } catch {
    return null;
  }
};

/**
 * Persist catalog after a successful Code Control load.
 */
export const writeProjectCatalogCache = (
  hubRoot: string,
  entries: ProjectRegistryEntry[],
  warningsByProjectId: Record<string, string[]>,
): void => {
  const filePath = path.join(hubRoot, CACHE_FILE);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload: ProjectCatalogCacheFile = {
    cachedAt: new Date().toISOString(),
    entries,
    warningsByProjectId,
  };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
};