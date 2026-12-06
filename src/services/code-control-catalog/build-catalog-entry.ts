import type {
  HubLocalConfig,
  ProjectLocalEntry,
  ProjectPortLeases,
  ProjectRegistryEntry,
  ProjectRegistryRepoEntry,
  HubProjectRepoRole,
} from '../projects/types';
import type { CodeControlSoftwareSystem, CodeControlSoftwareSystemRepo } from './types';
import {
  MIGRATIONS_DIR,
  POSTGRES_DEFAULTS,
  ROLE_LAYOUT,
  STANDARD_DATA_PLANE,
} from './catalog-constants';
import { resolveCatalogRole } from './resolve-catalog-role';
import { toHubProjectId } from './to-hub-project-id';
import { resolveProjectLocalEntry } from '../../utils/projects/resolve-project-local-entry';
import { readStorageMigrationsFromDisk } from '../../utils/projects/read-storage-migrations-from-disk';

const parseGithubOrg = (repoUrl: string): string | undefined =>
  repoUrl.match(/github\.com[/:]([^/]+)\//)?.[1];

export type BuildCatalogEntryResult = {
  entry: ProjectRegistryEntry;
  warnings: string[];
};

/**
 * Build one hub catalog row from Code Control plus machine-local overrides.
 */
export const buildCatalogEntry = (
  system: CodeControlSoftwareSystem,
  repos: CodeControlSoftwareSystemRepo[],
  localConfig: HubLocalConfig,
  hubProjectId: string = toHubProjectId(system.name),
): BuildCatalogEntryResult => {
  const warnings: string[] = [];
  const orgCounts = new Map<string, number>();
  for (const repo of repos) {
    const org = parseGithubOrg(repo.repo_url);
    if (org) orgCounts.set(org, (orgCounts.get(org) ?? 0) + 1);
  }
  const projectOrg = [...orgCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  const draftEntry: ProjectRegistryEntry = {
    id: hubProjectId,
    name: system.name,
    description: system.description ?? `${system.name} (from Code Control)`,
    repos: [],
    codeControl: { softwareSystemId: system.id, importedAt: '' },
  };

  const local = resolveProjectLocalEntry(localConfig, draftEntry);
  const ports = local?.ports;

  const resolvedRepos: { repo: CodeControlSoftwareSystemRepo; layout: NonNullable<ReturnType<typeof resolveCatalogRole>> }[] =
    [];
  for (const repo of repos) {
    const layout = resolveCatalogRole(repo.name, repo.role);
    if (!layout) {
      warnings.push(`Skipped ${repo.name}: the hub can't run role "${repo.role ?? 'none'}" yet`);
      continue;
    }
    resolvedRepos.push({ repo, layout });
  }
  resolvedRepos.sort(
    (a, b) =>
      ROLE_LAYOUT.findIndex((item) => item.role === a.layout.role) -
      ROLE_LAYOUT.findIndex((item) => item.role === b.layout.role),
  );

  const nextRepos: ProjectRegistryRepoEntry[] = [];
  for (const { repo, layout } of resolvedRepos) {
    const org = parseGithubOrg(repo.repo_url);
    const isWeb = layout.repoType === 'nextjs';
    const role = layout.role;
    const leasedPort = leasePortForRole(role, ports);

    nextRepos.push({
      repoType: layout.repoType,
      repoName: repo.name,
      role: layout.role,
      ...(isWeb && leasedPort ? { defaultWebPortStart: leasedPort } : {}),
      ...(!isWeb && leasedPort ? { defaultApiPort: leasedPort } : {}),
      ...(layout.healthPath ? { healthPath: layout.healthPath } : {}),
      ...(org && org !== projectOrg ? { githubOrg: org } : {}),
      ...(role === 'storage' && local?.storageStartWithRun ? { startWithRun: true } : {}),
    });
  }

  const storageRepo = nextRepos.find((repo) => repo.repoType === 'storage-express');
  const hasStorageAndExpress =
    !!storageRepo && nextRepos.some((repo) => repo.role === 'express');
  const legacySlug = hubProjectId;

  let localDatabase = undefined;
  if (storageRepo) {
    const storageDir = resolveStorageDir(local);
    const fromDisk =
      storageDir ? readStorageMigrationsFromDisk(storageDir, MIGRATIONS_DIR) : null;
    localDatabase = {
      kind: 'postgres' as const,
      databaseName: legacySlug.replace(/-/g, '_'),
      migrationsDir: MIGRATIONS_DIR,
      envRepo: 'storage-express' as const,
      postgres: POSTGRES_DEFAULTS,
      migrationFiles: fromDisk?.migrationFiles ?? [],
      expectedTables: fromDisk?.expectedTables ?? [],
    };
  }

  const entry: ProjectRegistryEntry = {
    id: hubProjectId,
    name: system.name,
    description: system.description ?? `${system.name} (from Code Control)`,
    ...(projectOrg && projectOrg !== 'Luckee-Core' ? { githubOrg: projectOrg } : {}),
    repos: nextRepos,
    ...(local?.webOpenPath ? { webOpenPath: local.webOpenPath } : {}),
    ...(local?.supabase ? { supabase: local.supabase } : {}),
    ...(localDatabase ? { localDatabase } : {}),
    ...(hasStorageAndExpress ? { dataPlane: STANDARD_DATA_PLANE } : {}),
    codeControl: { softwareSystemId: system.id, importedAt: '' },
  };

  return { entry, warnings };
};

const resolveStorageDir = (local?: ProjectLocalEntry): string | undefined => local?.storageExpressDir;

const leasePortForRole = (
  role: HubProjectRepoRole,
  ports?: ProjectPortLeases,
): number | undefined => {
  if (!ports) {
    return undefined;
  }
  if (role === 'storage') {
    return ports.storage;
  }
  if (role === 'express') {
    return ports.express;
  }
  if (role === 'web' || role === 'console') {
    return ports.web;
  }
  if (role === 'dispatcher') {
    return ports.dispatcher;
  }
  if (role === 'dispatcher-web') {
    return ports['dispatcher-web'];
  }
  return undefined;
};