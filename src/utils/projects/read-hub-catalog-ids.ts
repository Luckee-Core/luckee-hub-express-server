import fs from 'fs';
import path from 'path';

const FILE = 'data/hub-catalog-ids.json';

/**
 * Curated Luckee Hub project ids (kebab). Code Control has every software system;
 * the hub list is only these.
 */
export const readHubCatalogIds = (hubRoot: string): Set<string> => {
  const filePath = path.join(hubRoot, FILE);
  if (!fs.existsSync(filePath)) {
    return new Set();
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  if (!Array.isArray(parsed)) {
    return new Set();
  }
  return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0));
};