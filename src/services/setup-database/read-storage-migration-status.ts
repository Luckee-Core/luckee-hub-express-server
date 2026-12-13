import fs from 'fs';
import path from 'path';

import { runNvmShellCommand } from '../../utils/projects/run-nvm-shell-command';
import type { StorageMigrationStatus } from './types';

/**
 * Asks the storage repo which migrations are applied and pending (`db:apply-migrations -- --status --json`,
 * storage template ADR 011). Read-only: it never creates the database or the tracking table.
 */
export const readStorageMigrationStatus = async (
  storageDir: string,
  nvmSh: string,
): Promise<StorageMigrationStatus | { error: string }> => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(storageDir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    if (!pkg.scripts?.['db:apply-migrations']) {
      return { error: 'Storage repo has no db:apply-migrations script' };
    }
  } catch {
    return { error: 'Could not read the storage repo package.json' };
  }
  const result = await runNvmShellCommand({
    cwd: storageDir,
    nvmSh,
    command: 'npm run --silent db:apply-migrations -- --status --json',
    timeoutMs: 60_000,
    onOutput: () => undefined,
  }).catch((error: unknown) => ({ exitCode: 1, stdout: '', stderr: error instanceof Error ? error.message : String(error) }));
  const line = result.stdout
    .split('\n')
    .map((value) => value.trim())
    .reverse()
    .find((value) => value.startsWith('{'));
  if (result.exitCode !== 0 || !line) {
    const detail = (result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ');
    return { error: `Migration status failed${detail ? `: ${detail}` : ''}. Update the storage repo's migration script from the template if it has no --status mode.` };
  }
  try {
    return JSON.parse(line) as StorageMigrationStatus;
  } catch {
    return { error: 'Migration status was not valid JSON' };
  }
};
