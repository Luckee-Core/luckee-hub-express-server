import fs from 'fs';
import path from 'path';

import { readHubCatalogIds } from './read-hub-catalog-ids';

const FILE = 'data/hub-catalog-ids.json';

/**
 * Appends one project id to the curated hub list (data/hub-catalog-ids.json).
 * Returns false when the id is already listed.
 */
export const addHubCatalogId = (hubRoot: string, hubId: string): boolean => {
  const filePath = path.join(hubRoot, FILE);
  const ids = readHubCatalogIds(hubRoot);
  if (ids.has(hubId)) {
    return false;
  }
  const next = [...ids, hubId];
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return true;
};
