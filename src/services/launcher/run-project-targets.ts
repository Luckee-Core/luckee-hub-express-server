import {
  mergeProjectConfig,
  projectHasExpressRepo,
  projectHasNextjsRepo,
  projectHasStorageExpressRepo,
  readLocalConfig,
  shouldStartStorageWithRun,
} from '../../utils/projects';
import { getHubRoot } from '../../utils/projects/get-hub-root';
import type { ProjectRegistryEntry } from '../projects/types';

export type ProjectRunTarget = 'storage' | 'express' | 'web';

const RUN_TARGETS: ProjectRunTarget[] = ['storage', 'express', 'web'];

/**
 * Resolve which dev servers to start for a Run request. With no `requested` targets
 * (Run → All servers) storage is included only when `shouldStartStorageWithRun` says so.
 */
export const resolveRunTargets = (
  entry: ProjectRegistryEntry,
  requested?: ProjectRunTarget[] | null,
): ProjectRunTarget[] | { error: string } => {
  const available: ProjectRunTarget[] = [];
  if (projectHasStorageExpressRepo(entry)) {
    available.push('storage');
  }
  if (projectHasExpressRepo(entry)) {
    available.push('express');
  }
  if (projectHasNextjsRepo(entry)) {
    available.push('web');
  }

  if (available.length === 0) {
    return { error: 'Project has no Storage, Express or Web repo' };
  }

  if (!requested || requested.length === 0) {
    const expressDir = mergeProjectConfig(entry, readLocalConfig(getHubRoot()))?.expressDir;
    const startStorage = shouldStartStorageWithRun(entry, expressDir);
    const defaults = available.filter((target) => target !== 'storage' || startStorage);
    return defaults.length > 0 ? defaults : available;
  }

  const unique = [...new Set(requested)];
  for (const target of unique) {
    if (!available.includes(target)) {
      return { error: `Project has no ${target} repo` };
    }
  }

  return unique;
};

/**
 * Parse and validate `targets` from a launcher Run POST body.
 */
export const parseRunTargetsFromBody = (
  body: unknown,
): ProjectRunTarget[] | undefined | { error: string } => {
  if (body == null || typeof body !== 'object') {
    return undefined;
  }

  const raw = (body as { targets?: unknown }).targets;
  if (raw === undefined) {
    return undefined;
  }

  if (!Array.isArray(raw) || raw.length === 0) {
    return { error: 'targets must be a non-empty array' };
  }

  const parsed: ProjectRunTarget[] = [];
  for (const item of raw) {
    if (!RUN_TARGETS.includes(item as ProjectRunTarget)) {
      return { error: 'targets may only include storage, express and web' };
    }
    parsed.push(item as ProjectRunTarget);
  }

  return [...new Set(parsed)];
};

export const runTargetsInclude = (
  targets: ProjectRunTarget[],
  target: ProjectRunTarget,
): boolean => targets.includes(target);
