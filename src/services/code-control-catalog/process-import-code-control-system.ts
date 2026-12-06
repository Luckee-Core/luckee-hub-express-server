import { invokeCodeControlOperation } from '../../utils/code-control';
import { getHubRoot, readRegistry, writeRegistry } from '../../utils/projects';
import type {
  HubProjectRepoRole,
  ProjectRegistryEntry,
  ProjectRegistryRepoEntry,
  ProjectRegistryRepoType,
} from '../projects/types';
import { fetchStorageMigrations } from './fetch-storage-migrations';
import { toHubProjectId } from './to-hub-project-id';
import type {
  CodeControlSoftwareSystem,
  CodeControlSoftwareSystemRepo,
  ImportCodeControlSystemResult,
} from './types';

/** How each Code Control repo role runs in the hub, in registry order. */
const ROLE_LAYOUT: {
  role: HubProjectRepoRole;
  repoType: ProjectRegistryRepoType;
  healthPath?: string;
}[] = [
  { role: 'storage', repoType: 'storage-express', healthPath: '/api/storage/health' },
  { role: 'express', repoType: 'express', healthPath: '/api/health' },
  { role: 'web', repoType: 'nextjs' },
  { role: 'console', repoType: 'nextjs' },
  { role: 'dispatcher', repoType: 'express', healthPath: '/api/health' },
  { role: 'dispatcher-web', repoType: 'nextjs' },
];

const MIGRATIONS_DIR = 'migrations';

const POSTGRES_DEFAULTS = {
  host: '127.0.0.1',
  port: 5432,
  formula: 'postgresql@16',
  installCommand: 'brew install postgresql@16',
  startCommand: 'brew services start postgresql@16',
  stopCommand: 'brew services stop postgresql@16',
};

const STANDARD_DATA_PLANE = {
  modeKey: 'CANONICAL_DATA_ACCESS_MODE',
  options: [
    { id: 'direct', label: 'Direct storage', value: 'direct', keys: ['STORAGE_URL', 'STORAGE_SECRET'] },
    {
      id: 'gateway',
      label: 'Studio gateway',
      value: 'gateway',
      keys: ['MAIN_GATEWAY_URL', 'MAIN_GATEWAY_PROJECT_ID', 'DISPATCHER_GATE_SECRET'],
    },
  ],
};

/** The port Code Control assigned per hub role (dispatcher delivery), when there is one. */
const codeControlPorts = (system: CodeControlSoftwareSystem): Partial<Record<HubProjectRepoRole, number>> => {
  const ports: Partial<Record<HubProjectRepoRole, number>> = {};
  if (system.dispatcher_storage_port) ports.storage = system.dispatcher_storage_port;
  if (system.dispatcher_api_port) ports.express = system.dispatcher_api_port;
  if (system.dispatcher_port) ports.dispatcher = system.dispatcher_port;
  if (system.dispatcher_web_port) ports['dispatcher-web'] = system.dispatcher_web_port;
  return ports;
};

const parseGithubOrg = (repoUrl: string): string | undefined =>
  repoUrl.match(/github\.com[/:]([^/]+)\//)?.[1];

const highestRegistryPort = (registry: ProjectRegistryEntry[]): number =>
  registry
    .flatMap((entry) => entry.repos)
    .reduce((max, repo) => Math.max(max, repo.defaultApiPort ?? 0, repo.defaultWebPortStart ?? 0), 3000);

/**
 * Adds a Code Control software system to the hub catalog, or refreshes it when it is already there.
 * Ports Code Control assigned (dispatcher delivery) are used for storage, API, dispatcher and dispatcher web;
 * otherwise ports already assigned to a repo are kept, and new repos take the next free ports after the catalog's highest.
 */
export const processImportCodeControlSystem = async (
  softwareSystemId: string,
): Promise<ImportCodeControlSystemResult | { error: string }> => {
  const [system, repos] = await Promise.all([
    invokeCodeControlOperation<CodeControlSoftwareSystem | null>('getSoftwareSystemById', [softwareSystemId]),
    invokeCodeControlOperation<CodeControlSoftwareSystemRepo[]>('getSoftwareSystemReposBySoftwareSystemId', [
      softwareSystemId,
    ]),
  ]);
  if (!system) {
    return { error: 'Software system not found in Code Control' };
  }
  if (repos.length === 0) {
    return { error: `${system.name} has no repos in Code Control yet` };
  }

  const hubRoot = getHubRoot();
  const registry = readRegistry(hubRoot);
  const projectId = toHubProjectId(system.name);
  const linked = registry.find((entry) => entry.codeControl?.softwareSystemId === system.id);
  const sameId = registry.find((entry) => entry.id === projectId);
  if (!linked && sameId?.codeControl) {
    return {
      error: `Hub project "${projectId}" is already linked to a different Code Control system with the same name`,
    };
  }
  const existing = linked ?? sameId;

  const warnings: string[] = [];
  const orgCounts = new Map<string, number>();
  for (const repo of repos) {
    const org = parseGithubOrg(repo.repo_url);
    if (org) orgCounts.set(org, (orgCounts.get(org) ?? 0) + 1);
  }
  const projectOrg = [...orgCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  // Code Control's dispatcher ports win: the project dispatcher spawns storage and the API on them.
  const assigned = codeControlPorts(system);
  const reserved = new Set(Object.values(assigned).filter((port): port is number => typeof port === 'number'));
  let nextPort = highestRegistryPort(registry) + 1;
  const takeNextPort = (): number => {
    while (reserved.has(nextPort)) nextPort++;
    return nextPort++;
  };
  const nextRepos: ProjectRegistryRepoEntry[] = [];
  for (const layout of ROLE_LAYOUT) {
    for (const repo of repos.filter((candidate) => candidate.role === layout.role)) {
      const previous = existing?.repos.find((candidate) => candidate.repoName === repo.name);
      const org = parseGithubOrg(repo.repo_url);
      const isWeb = layout.repoType === 'nextjs';
      const port =
        assigned[layout.role] ??
        (isWeb ? previous?.defaultWebPortStart : previous?.defaultApiPort) ??
        takeNextPort();
      nextRepos.push({
        repoType: layout.repoType,
        repoName: repo.name,
        role: layout.role,
        ...(isWeb ? { defaultWebPortStart: port } : { defaultApiPort: port }),
        ...(layout.healthPath ? { healthPath: previous?.healthPath ?? layout.healthPath } : {}),
        ...(org && org !== projectOrg ? { githubOrg: org } : {}),
      });
    }
  }
  const knownRoles = new Set(ROLE_LAYOUT.map((layout) => layout.role as string));
  for (const repo of repos.filter((candidate) => !knownRoles.has(candidate.role ?? ''))) {
    warnings.push(`Skipped ${repo.name}: the hub can't run role "${repo.role ?? 'none'}" yet`);
  }
  if (nextRepos.length === 0) {
    return { error: `None of ${system.name}'s repos have a role the hub can run` };
  }

  const storageRepo = nextRepos.find((repo) => repo.repoType === 'storage-express');
  let localDatabase = existing?.localDatabase;
  if (storageRepo) {
    try {
      const migrations = await fetchStorageMigrations(
        storageRepo.githubOrg ?? projectOrg ?? 'Luckee-Core',
        storageRepo.repoName,
        localDatabase?.migrationsDir ?? MIGRATIONS_DIR,
      );
      localDatabase = {
        kind: 'postgres',
        databaseName: projectId.replace(/-/g, '_'),
        migrationsDir: MIGRATIONS_DIR,
        envRepo: 'storage-express',
        postgres: POSTGRES_DEFAULTS,
        ...localDatabase,
        migrationFiles: migrations.migrationFiles,
        expectedTables: migrations.expectedTables,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
      warnings.push(`Couldn't read ${storageRepo.repoName}/${MIGRATIONS_DIR} from GitHub (${message}); local database not set up`);
    }
  }

  const hasStorageAndExpress = !!storageRepo && nextRepos.some((repo) => repo.role === 'express');
  const entry: ProjectRegistryEntry = {
    ...existing,
    id: existing?.id ?? projectId,
    name: existing?.name ?? system.name,
    description: existing?.description || system.description || `${system.name} (from Code Control)`,
    ...(projectOrg && projectOrg !== 'Luckee-Core' ? { githubOrg: projectOrg } : {}),
    repos: nextRepos,
    ...(localDatabase ? { localDatabase } : {}),
    ...(existing?.dataPlane || hasStorageAndExpress
      ? { dataPlane: existing?.dataPlane ?? STANDARD_DATA_PLANE }
      : {}),
    codeControl: { softwareSystemId: system.id, importedAt: new Date().toISOString() },
  };

  const nextRegistry = existing
    ? registry.map((candidate) => (candidate.id === existing.id ? entry : candidate))
    : [...registry, entry];
  writeRegistry(hubRoot, nextRegistry);

  return {
    projectId: entry.id,
    created: !existing,
    repoNames: nextRepos.map((repo) => repo.repoName),
    warnings,
  };
};
