import path from 'path';

import { MIGRATIONS_DIR, POSTGRES_DEFAULTS, STANDARD_DATA_PLANE } from '../../services/code-control-catalog/catalog-constants';
import type {
  HubLocalConfig,
  HubProjectRepoRole,
  ProjectLocalEntry,
  ProjectPortLeases,
  ProjectRegistryEntry,
  ProjectRegistryRepoEntry,
} from '../../services/projects/types';
import { readStorageMigrationsFromDisk } from './read-storage-migrations-from-disk';

const hasCheckoutPaths = (local: ProjectLocalEntry): boolean =>
  !!(
    local.webDir ||
    local.expressDir ||
    local.storageExpressDir ||
    local.dispatcherDir ||
    (local as ProjectLocalEntry & { dispatcherExpressDir?: string }).dispatcherExpressDir
  );

const dirBaseName = (dir: string): string => path.basename(dir);

const titleFromId = (id: string): string =>
  id
    .replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Project')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const leasePort = (role: HubProjectRepoRole, ports?: ProjectPortLeases): number | undefined => {
  if (!ports) {
    return undefined;
  }
  if (role === 'storage') {
    return ports.storage;
  }
  if (role === 'express' || role === 'dispatcher') {
    return role === 'dispatcher' ? ports.dispatcher : ports.express;
  }
  if (role === 'web' || role === 'console') {
    return ports.web;
  }
  if (role === 'dispatcher-web') {
    return ports['dispatcher-web'];
  }
  return undefined;
};

const resolveDispatcherDir = (local: ProjectLocalEntry): string | undefined =>
  local.dispatcherDir ??
  (local as ProjectLocalEntry & { dispatcherExpressDir?: string }).dispatcherExpressDir;

const buildReposFromLocal = (
  local: ProjectLocalEntry,
  ports?: ProjectPortLeases,
): ProjectRegistryRepoEntry[] => {
  const repos: ProjectRegistryRepoEntry[] = [];
  const storageDir = local.storageExpressDir;
  const expressDir = local.expressDir;
  const dispatcherDir = resolveDispatcherDir(local);

  if (storageDir) {
    repos.push({
      role: 'storage',
      repoType: 'storage-express',
      repoName: dirBaseName(storageDir),
      healthPath: '/api/storage/health',
      defaultApiPort: leasePort('storage', ports),
      ...(local.storageStartWithRun ? { startWithRun: true } : {}),
    });
  }

  if (expressDir && expressDir !== storageDir) {
    const storageLike = expressDir.includes('storage-express');
    if (storageLike) {
      repos.push({
        role: 'storage',
        repoType: 'storage-express',
        repoName: dirBaseName(expressDir),
        healthPath: '/api/storage/health',
        defaultApiPort: leasePort('storage', ports),
      });
    } else {
      const repoName = dirBaseName(expressDir);
      repos.push({
        role: 'express',
        repoType: 'express',
        repoName,
        healthPath:
          repoName === 'on-device-dispatcher-express-server' ? '/api/dispatcher/health' : '/api/health',
        defaultApiPort: leasePort('express', ports),
      });
    }
  }

  if (dispatcherDir) {
    repos.push({
      role: 'dispatcher',
      repoType: 'express',
      repoName: dirBaseName(dispatcherDir),
      healthPath: '/api/health',
      defaultApiPort: leasePort('dispatcher', ports),
    });
  }

  if (local.webDir) {
    const dispatcherWebPort = leasePort('dispatcher-web', ports);
    const webPort = leasePort('web', ports);
    const role: HubProjectRepoRole =
      dispatcherWebPort && (!webPort || dispatcherWebPort !== webPort) ? 'dispatcher-web' : 'web';
    const port = role === 'dispatcher-web' ? dispatcherWebPort : webPort;
    repos.push({
      role,
      repoType: 'nextjs',
      repoName: dirBaseName(local.webDir),
      ...(port ? { defaultWebPortStart: port } : {}),
    });
    if (webPort && role === 'dispatcher-web' && webPort !== dispatcherWebPort) {
      repos.push({
        role: 'web',
        repoType: 'nextjs',
        repoName: `${dirBaseName(local.webDir)}-web`,
        defaultWebPortStart: webPort,
      });
    }
  }

  return repos;
};

const buildOneLocalEntry = (id: string, local: ProjectLocalEntry): ProjectRegistryEntry | null => {
  if (!hasCheckoutPaths(local)) {
    return null;
  }
  const repos = buildReposFromLocal(local, local.ports);
  if (repos.length === 0) {
    return null;
  }

  const storageRepo = repos.find((repo) => repo.role === 'storage');
  const hasStorageAndExpress = !!storageRepo && repos.some((repo) => repo.role === 'express');
  const slugForDb = id.includes('-') && !id.match(/^[0-9a-f-]{36}$/i) ? id : id.replace(/-/g, '_');

  let localDatabase: ProjectRegistryEntry['localDatabase'];
  if (storageRepo) {
    const storageDir = local.storageExpressDir ?? local.expressDir;
    const fromDisk =
      storageDir && storageDir.includes('storage')
        ? readStorageMigrationsFromDisk(storageDir, MIGRATIONS_DIR)
        : null;
    localDatabase = {
      kind: 'postgres',
      databaseName: slugForDb.replace(/-/g, '_'),
      migrationsDir: MIGRATIONS_DIR,
      envRepo: 'storage-express',
      postgres: POSTGRES_DEFAULTS,
      migrationFiles: fromDisk?.migrationFiles ?? [],
      expectedTables: fromDisk?.expectedTables ?? [],
    };
  }

  return {
    id,
    name: titleFromId(id),
    description: `${titleFromId(id)} (from hub.local.json — start the studio gateway for the full catalog)`,
    repos,
    ...(local.webOpenPath ? { webOpenPath: local.webOpenPath } : {}),
    ...(local.supabase ? { supabase: local.supabase } : {}),
    ...(localDatabase ? { localDatabase } : {}),
    ...(hasStorageAndExpress ? { dataPlane: STANDARD_DATA_PLANE } : {}),
  };
};

/**
 * Bootstrap catalog rows from machine paths when Code Control cannot be reached (e.g. gateway down).
 */
export const buildCatalogFromLocalConfig = (
  localConfig: HubLocalConfig,
): { entries: ProjectRegistryEntry[]; warningsByProjectId: Record<string, string[]> } => {
  const projects = localConfig.projects ?? {};
  const entries: ProjectRegistryEntry[] = [];
  const warningsByProjectId: Record<string, string[]> = {};

  for (const [id, local] of Object.entries(projects)) {
    if (local.enabled === false) {
      continue;
    }
    const entry = buildOneLocalEntry(id, local);
    if (!entry) {
      continue;
    }
    entries.push(entry);
    warningsByProjectId[id] = [
      'Catalog is offline — showing this project from hub.local.json only. Start the main gateway, then refresh.',
    ];
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));
  return { entries, warningsByProjectId };
};