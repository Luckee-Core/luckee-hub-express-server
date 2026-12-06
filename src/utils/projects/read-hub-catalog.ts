import fs from 'fs';
import path from 'path';

import type { ProjectRegistryEntry } from '../../services/projects/types';

const FILE = 'data/hub-catalog.json';

/**
 * Curated Luckee Hub projects (the list the laptop shows). Used when Code Control
 * is down and to fill any id the live query did not return.
 */
export const readHubCatalog = (hubRoot: string): ProjectRegistryEntry[] => {
  const filePath = path.join(hubRoot, FILE);
  if (!fs.existsSync(filePath)) {
    return [];
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((entry): entry is ProjectRegistryEntry => {
    return !!entry && typeof entry === 'object' && typeof (entry as ProjectRegistryEntry).id === 'string';
  });
};