import { readEnvKey } from '../supabase-config/upsert-env-keys';
import type { ProjectRegistryEntry } from '../../services/projects/types';
import { getStorageExpressRegistryRepo } from './get-registry-repo';

/**
 * Whether Run → All servers (and a launch link) should start this project's storage server:
 * the storage repo sets `startWithRun`, or the API's data-plane env key is `direct`.
 * Storage that a project dispatcher spawns must not be started here — the dispatcher replaces
 * a listener it did not start.
 */
export const shouldStartStorageWithRun = (
  entry: ProjectRegistryEntry,
  expressDir?: string,
): boolean => {
  const storageRepo = getStorageExpressRegistryRepo(entry);
  if (!storageRepo) {
    return false;
  }
  if (storageRepo.startWithRun) {
    return true;
  }
  if (!entry.dataPlane || !expressDir) {
    return false;
  }
  const mode = readEnvKey(expressDir, entry.dataPlane.modeKey);
  return mode?.trim().toLowerCase() === 'direct';
};
