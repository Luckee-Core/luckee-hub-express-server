import fs from 'fs';
import path from 'path';

import { getHubRoot } from '../../utils/projects/get-hub-root';
import type { SetupVerifyResult } from './types';

const filePath = (projectId: string): string => path.join(getHubRoot(), 'data', 'setup-verify', `${projectId}.json`);

/** Reads the project's last verify result, or null when verify has not run. */
export const readVerifyResult = (projectId: string): SetupVerifyResult | null => {
  try {
    return JSON.parse(fs.readFileSync(filePath(projectId), 'utf8')) as SetupVerifyResult;
  } catch {
    return null;
  }
};

/** Saves the project's verify result (machine-local data, like the other `data/` files). */
export const writeVerifyResult = (result: SetupVerifyResult): void => {
  const target = filePath(result.projectId);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(result, null, 2)}\n`);
};
