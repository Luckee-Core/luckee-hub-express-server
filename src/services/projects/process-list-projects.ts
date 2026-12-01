import path from 'path';

import {
  buildProjectRepos,
  DEFAULT_GITHUB_ORG,
  getExpressRegistryRepo,
  getStorageExpressRegistryRepo,
  projectHasStorageExpressRepo,
  probeProjectLiveAsync,
  probeProjectStatus,
  readLocalConfig,
  readRegistry,
  resolveProjectWorkspaceFile,
} from '../../utils/projects';
import { isPostgresConsumer } from '../../utils/local-database';
import type { ProjectLiveResult } from '../../utils/projects';
import type { ListProjectsData, ProjectLocalEntry, ProjectRegistryEntry } from './types';

type ProcessListProjectsOptions = {
  /** When true, curl/lsof each project port (slower). Default false — filesystem checks only. */
  liveProbe?: boolean;
};

/**
 * Build one project card from registry + local config, optionally with live port probes.
 */
export const buildProjectCard = (
  entry: ProjectRegistryEntry,
  local: ProjectLocalEntry | undefined,
  liveProbe: boolean,
  live?: ProjectLiveResult,
): ListProjectsData['projects'][number] => {
  const { hookStatus, webUrl, apiPort: liveApiPort, storageRunning } = probeProjectStatus(
    entry,
    local,
    {
      liveProbe,
      live,
    },
  );
  const expressRepo = getExpressRegistryRepo(entry);
  const storageRepo = getStorageExpressRegistryRepo(entry);
  const registryApiPort = expressRepo?.defaultApiPort ?? 0;
  const storagePort = storageRepo?.defaultApiPort ?? 0;

  return {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    hookStatus,
    enabled: local?.enabled !== false,
    apiPort: liveApiPort ?? registryApiPort,
    webUrl,
    paths: local ? { workspaceFile: resolveProjectWorkspaceFile(local) } : undefined,
    localDatabaseSupported: !!entry.localDatabase,
    supabaseSupported: !!entry.supabase,
    dataPlane: entry.dataPlane,
    postgresActiveConsumer: entry.localDatabase ? isPostgresConsumer(entry.id) : false,
    storageExpressSupported: projectHasStorageExpressRepo(entry),
    storagePort,
    storageRunning: liveProbe || live ? storageRunning : undefined,
  };
};

/**
 * Live project card without blocking the event loop: filesystem checks first, then (only for
 * set-up projects) the async listener-snapshot probe.
 */
export const buildProjectCardLive = async (
  entry: ProjectRegistryEntry,
  local: ProjectLocalEntry | undefined,
): Promise<ListProjectsData['projects'][number]> => {
  const offline = buildProjectCard(entry, local, false);
  if (!local || offline.hookStatus !== 'configured') {
    return offline;
  }
  const live = await probeProjectLiveAsync(entry, local);
  return buildProjectCard(entry, local, true, live);
};

/**
 * Build project cards and flat repo rows from registry, local config, and optional live probes.
 */
export const processListProjects = async (
  options: ProcessListProjectsOptions = {},
): Promise<ListProjectsData> => {
  const liveProbe = options.liveProbe ?? false;
  const hubRoot = path.resolve(__dirname, '../../..');
  const registry = readRegistry(hubRoot);
  const localConfig = readLocalConfig(hubRoot);
  const githubOrg = localConfig.githubOrg ?? DEFAULT_GITHUB_ORG;

  const repos = registry.flatMap((entry) => {
    const local = localConfig.projects?.[entry.id];
    return buildProjectRepos(entry, local, githubOrg);
  });

  const projects = liveProbe
    ? await Promise.all(
        registry.map((entry) => buildProjectCardLive(entry, localConfig.projects?.[entry.id])),
      )
    : registry.map((entry) => buildProjectCard(entry, localConfig.projects?.[entry.id], false));

  return { projects, repos };
};
