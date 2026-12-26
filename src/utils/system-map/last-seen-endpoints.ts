import fs from 'fs';
import path from 'path';

import type { SystemMapEndpoint } from '../../services/system-map/types';
import { getHubRoot } from '../projects';

export type LastSeenEndpoints = Record<string, { seenAt: string; items: SystemMapEndpoint[] }>;

const getFilePath = (): string => path.join(getHubRoot(), 'data', 'system-map', 'last-seen.json');

/** Endpoints saved from earlier live answers (gitignored); empty when missing or unreadable. */
export const readLastSeenEndpoints = (): LastSeenEndpoints => {
  try {
    return JSON.parse(fs.readFileSync(getFilePath(), 'utf8')) as LastSeenEndpoints;
  } catch {
    return {};
  }
};

/** Saves the lists through a temp file, so a crash never leaves half a file. */
export const writeLastSeenEndpoints = (lastSeen: LastSeenEndpoints): void => {
  const filePath = getFilePath();
  fs.writeFileSync(`${filePath}.tmp`, `${JSON.stringify(lastSeen, null, 2)}\n`);
  fs.renameSync(`${filePath}.tmp`, filePath);
};
