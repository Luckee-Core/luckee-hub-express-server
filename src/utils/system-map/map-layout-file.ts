import fs from 'fs';
import path from 'path';

import type { SystemMapLayout } from '../../services/system-map/types';
import { getHubRoot } from '../projects';
import { parseMapLayout } from './parse-map-layout';

const getFilePath = (): string => path.join(getHubRoot(), 'data', 'system-map', 'layout.json');

/** The saved arrangement; empty before the first save. Throws on a damaged file, so it is never overwritten. */
export const readMapLayout = (): SystemMapLayout => {
  const filePath = getFilePath();
  if (!fs.existsSync(filePath)) {
    return { positions: {}, labels: [], groups: [], plannedLinks: [], lineLabels: {}, structures: [] };
  }
  try {
    return parseMapLayout(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`data/system-map/layout.json could not be read: ${reason}`);
  }
};

/** Saves through a temp file, so a crash never leaves half a file. */
export const writeMapLayout = (layout: SystemMapLayout): void => {
  const filePath = getFilePath();
  fs.writeFileSync(`${filePath}.tmp`, `${JSON.stringify(layout, null, 2)}\n`);
  fs.renameSync(`${filePath}.tmp`, filePath);
};
