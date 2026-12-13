import fs from 'fs';
import path from 'path';

import type { SetupStageCheck } from '../../utils/setup-stages';

/**
 * Checks that every `spawn.cwd` in the dispatcher's `dispatcher.services.json` exists inside the project
 * folder (ADR 040). Code Control writes these paths; a mismatch means the checkout moved.
 */
export const checkSpawnFolders = (dispatcherDir: string | undefined, projectRoot: string | undefined): SetupStageCheck | null => {
  if (!dispatcherDir) return null;
  const filePath = path.join(dispatcherDir, 'dispatcher.services.json');
  if (!fs.existsSync(filePath)) {
    return { id: 'spawn-folders', label: 'Dispatcher spawn folders', status: 'fail', detail: 'dispatcher.services.json is missing' };
  }
  let cwds: string[];
  try {
    const file = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { services?: { spawn?: { cwd?: string } }[] };
    cwds = (file.services ?? []).flatMap((service) => (service.spawn?.cwd ? [service.spawn.cwd] : []));
  } catch {
    return { id: 'spawn-folders', label: 'Dispatcher spawn folders', status: 'fail', detail: 'dispatcher.services.json is not valid JSON' };
  }
  const bad = cwds.filter(
    (cwd) => !fs.existsSync(cwd) || (projectRoot !== undefined && !path.resolve(cwd).startsWith(`${path.resolve(projectRoot)}${path.sep}`)),
  );
  return bad.length === 0
    ? { id: 'spawn-folders', label: 'Dispatcher spawn folders', status: 'pass', detail: `${cwds.length} folders found` }
    : {
        id: 'spawn-folders',
        label: 'Dispatcher spawn folders',
        status: 'fail',
        detail: `Missing or outside ${projectRoot ?? 'the project folder'}: ${bad.join(', ')}. Re-deliver the dispatcher from Code Control.`,
      };
};
