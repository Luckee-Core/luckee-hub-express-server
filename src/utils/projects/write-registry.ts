import fs from 'fs';
import path from 'path';

import type { ProjectRegistryEntry } from '../../services/projects/types';

/**
 * Atomically write the committed project catalog data/projects.registry.json.
 */
export const writeRegistry = (hubRoot: string, registry: ProjectRegistryEntry[]): void => {
  const filePath = path.join(hubRoot, 'data', 'projects.registry.json');
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(registry, null, 2)}\n`);
  fs.renameSync(tempPath, filePath);
};
