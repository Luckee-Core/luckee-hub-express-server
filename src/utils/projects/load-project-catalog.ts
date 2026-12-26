import path from 'path';

import { invokeCodeControlOperation } from '../code-control';
import { buildCatalogEntry } from '../../services/code-control-catalog/build-catalog-entry';
import type { CodeControlSoftwareSystem, CodeControlSoftwareSystemRepo } from '../../services/code-control-catalog/types';
import type { ProjectRegistryEntry } from '../../services/projects/types';
import { toHubProjectId } from '../../services/code-control-catalog/to-hub-project-id';
import { buildCatalogFromLocalConfig } from './build-catalog-from-local-config';
import { matchHubCatalogSystem } from './match-hub-catalog-system';
import { migrateRegistryToLocalIfPresent } from './migrate-registry-to-local';
import { readProjectCatalogCache, writeProjectCatalogCache } from './project-catalog-cache';
import { readHubCatalog } from './read-hub-catalog';
import { readHubCatalogIds } from './read-hub-catalog-ids';
import { readLocalConfig } from './read-local-config';

export type CatalogLoadSource = 'code-control' | 'cache' | 'local';

export type LoadedProjectCatalog = {
  entries: ProjectRegistryEntry[];
  warningsByProjectId: Record<string, string[]>;
  /** When not code-control, hub UI should warn but still allow Play (e.g. main gateway). */
  catalogSource: CatalogLoadSource;
  catalogWarning?: string;
};

let migrationDone = false;

const ensureRegistryMigrated = (hubRoot: string): void => {
  if (migrationDone) {
    return;
  }
  migrateRegistryToLocalIfPresent(hubRoot);
  migrationDone = true;
};

const loadFromCodeControl = async (
  hubRoot: string,
): Promise<Omit<LoadedProjectCatalog, 'catalogSource' | 'catalogWarning'>> => {
  const [systems, repos] = await Promise.all([
    invokeCodeControlOperation<CodeControlSoftwareSystem[]>('getAllSoftwareSystems'),
    invokeCodeControlOperation<CodeControlSoftwareSystemRepo[]>('getAllSoftwareSystemRepos'),
  ]);

  const localConfig = readLocalConfig(hubRoot);
  const hubIds = readHubCatalogIds(hubRoot);
  const warningsByProjectId: Record<string, string[]> = {};
  const entries: ProjectRegistryEntry[] = [];
  const localCatalog = buildCatalogFromLocalConfig(localConfig);
  const localById = new Map(localCatalog.entries.map((entry) => [entry.id, entry]));

  for (const hubId of hubIds) {
    const matched = matchHubCatalogSystem(hubId, systems, repos);
    if (matched && matched.repos.length > 0) {
      const { entry, warnings } = buildCatalogEntry(
        matched.system,
        matched.repos,
        localConfig,
        hubId,
      );
      if (toHubProjectId(matched.system.name) !== hubId) {
        entry.name = titleFromHubId(hubId);
      }
      entries.push(entry);
      if (warnings.length > 0) {
        warningsByProjectId[hubId] = warnings;
      }
      continue;
    }

    const localEntry = localById.get(hubId);
    if (localEntry) {
      entries.push(localEntry);
    }
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));
  writeProjectCatalogCache(hubRoot, entries, warningsByProjectId);
  return { entries, warningsByProjectId };
};

const titleFromHubId = (hubId: string): string =>
  hubId
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const degradedWarning = (cause: string): string =>
  `Studio catalog is offline (${cause}). Showing projects from this Mac so you can start the main gateway (on-device-dispatcher on port 3010), then refresh.`;

/**
 * Active software systems from Code Control when reachable; otherwise cache or hub.local.json bootstrap.
 */
const fillMissingHubCatalogEntries = (
  hubRoot: string,
  entries: ProjectRegistryEntry[],
): ProjectRegistryEntry[] => {
  const have = new Set(entries.map((entry) => entry.id));
  const missing = readHubCatalog(hubRoot).filter((entry) => !have.has(entry.id));
  return [...entries, ...missing];
};

const fillEmptyReposFromLocal = (
  hubRoot: string,
  entries: ProjectRegistryEntry[],
): ProjectRegistryEntry[] => {
  const fromLocal = buildCatalogFromLocalConfig(readLocalConfig(hubRoot));
  const localById = new Map(fromLocal.entries.map((entry) => [entry.id, entry]));
  return entries.map((entry) => {
    if (entry.repos.length > 0) {
      return entry;
    }
    const localEntry = localById.get(entry.id);
    if (!localEntry || localEntry.repos.length === 0) {
      return entry;
    }
    return { ...entry, repos: localEntry.repos, ...(localEntry.localDatabase ? { localDatabase: localEntry.localDatabase } : {}) };
  });
};

const restrictToHubCatalog = (
  hubRoot: string,
  entries: ProjectRegistryEntry[],
  warningsByProjectId: Record<string, string[]>,
): { entries: ProjectRegistryEntry[]; warningsByProjectId: Record<string, string[]> } => {
  const hubIds = readHubCatalogIds(hubRoot);
  if (hubIds.size === 0) {
    return { entries, warningsByProjectId };
  }

  const nextEntries: ProjectRegistryEntry[] = [];
  const nextWarnings: Record<string, string[]> = {};
  for (const entry of entries) {
    const id = hubIds.has(entry.id) ? entry.id : toHubProjectId(entry.name);
    if (!hubIds.has(id)) {
      continue;
    }
    nextEntries.push({ ...entry, id });
    const warnings = warningsByProjectId[entry.id] ?? warningsByProjectId[id];
    if (warnings) {
      nextWarnings[id] = warnings;
    }
  }
  nextEntries.sort((a, b) => a.name.localeCompare(b.name));
  return { entries: nextEntries, warningsByProjectId: nextWarnings };
};

export type LoadProjectCatalogOptions = {
  /** Use the last saved Code Control catalog when there is one, so nothing on the studio is called (ADR 042). */
  preferCache?: boolean;
};

export const loadProjectCatalog = async (
  hubRoot?: string,
  options: LoadProjectCatalogOptions = {},
): Promise<LoadedProjectCatalog> => {
  const root = hubRoot ?? path.resolve(__dirname, '../../..');
  ensureRegistryMigrated(root);

  if (options.preferCache) {
    const saved = readProjectCatalogCache(root);
    if (saved && saved.entries.length > 0) {
      const restricted = restrictToHubCatalog(root, saved.entries, saved.warningsByProjectId);
      return {
        ...restricted,
        entries: fillEmptyReposFromLocal(root, fillMissingHubCatalogEntries(root, restricted.entries)),
        catalogSource: 'cache',
      };
    }
  }

  try {
    const loaded = await loadFromCodeControl(root);
    const restricted = restrictToHubCatalog(root, loaded.entries, loaded.warningsByProjectId);
    return {
      ...restricted,
      entries: fillEmptyReposFromLocal(root, fillMissingHubCatalogEntries(root, restricted.entries)),
      catalogSource: 'code-control',
    };
  } catch (error: unknown) {
    const cause = error instanceof Error ? error.message : String(error);
    const cached = readProjectCatalogCache(root);
    if (cached && cached.entries.length > 0) {
      const restricted = restrictToHubCatalog(root, cached.entries, cached.warningsByProjectId);
      return {
        ...restricted,
        entries: fillEmptyReposFromLocal(root, fillMissingHubCatalogEntries(root, restricted.entries)),
        catalogSource: 'cache',
        catalogWarning: degradedWarning(cause),
      };
    }

    const localConfig = readLocalConfig(root);
    const fromLocal = buildCatalogFromLocalConfig(localConfig);
    const restricted = restrictToHubCatalog(root, fromLocal.entries, fromLocal.warningsByProjectId);
    const entries = fillMissingHubCatalogEntries(root, restricted.entries);
    if (entries.length > 0) {
      return {
        entries,
        warningsByProjectId: restricted.warningsByProjectId,
        catalogSource: 'local',
        catalogWarning: degradedWarning(cause),
      };
    }

    throw error;
  }
};