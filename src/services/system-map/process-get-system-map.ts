import type { HubProject, HubProjectRepo } from '../projects/types';
import { processListProjects } from '../projects/process-list-projects';
import { processGetUiPreferences } from '../projects/process-ui-preferences';
import {
  fetchStudioState,
  mergeDuplicateProjects,
  readCodeEndpoints,
  readLastCommitAt,
  readLastSeenEndpoints,
  readMapConfig,
  readMapLinks,
  resolveEndpointList,
  writeLastSeenEndpoints,
} from '../../utils/system-map';
import type { StudioState } from '../../utils/system-map';
import type { SystemMapData, SystemMapEndpoint, SystemMapProject } from './types';

const ERROR_MAX = 160;

const endpointKey = (method: string, path: string): string => `${method.toUpperCase()} ${path}`;

const stripProjectPrefix = (projectId: string, path: string): string =>
  path.startsWith(`/${projectId}/`) ? path.slice(projectId.length + 1) : path;

/** Service errors can carry a whole log tail; the map shows the first line only. */
const firstLine = (text: string | null): string | null =>
  text ? (text.split(/\r?\n/, 1)[0].trim().slice(0, ERROR_MAX) || null) : null;

/**
 * Live endpoints per project. The main gateway's list has no app-to-app flag, so it comes from the
 * app-to-app gateway, or from the saved / code lists while that gateway has not loaded the project.
 */
const buildLiveEndpoints = (
  studio: StudioState,
  known: Record<string, SystemMapEndpoint[]>,
): Record<string, SystemMapEndpoint[]> => {
  const expressByProject = new Map<string, Set<string>>();
  for (const row of studio.expressEndpoints ?? []) {
    const keys = expressByProject.get(row.project_id) ?? new Set<string>();
    keys.add(endpointKey(row.http_method, stripProjectPrefix(row.project_id, row.path)));
    expressByProject.set(row.project_id, keys);
  }
  const live: Record<string, SystemMapEndpoint[]> = {};
  for (const row of studio.exposedCatalog?.endpoints ?? []) {
    const path = stripProjectPrefix(row.projectId, row.path);
    const key = endpointKey(row.method, path);
    const loaded = expressByProject.get(row.projectId);
    const appToApp = loaded
      ? loaded.has(key)
      : (known[row.projectId] ?? []).some((item) => item.appToApp && endpointKey(item.method, item.path) === key);
    (live[row.projectId] ??= []).push({ method: row.method, path, summary: row.summary, appToApp });
  }
  return live;
};

const readNewestCommit = async (repos: HubProjectRepo[]): Promise<string | null> => {
  const dates = await Promise.all(
    repos.filter((repo) => repo.dirExists && repo.localDir).map((repo) => readLastCommitAt(repo.localDir as string)),
  );
  return dates
    .filter((date): date is string => date !== null)
    .reduce<string | null>((newest, date) => (!newest || Date.parse(date) > Date.parse(newest) ? date : newest), null);
};

/**
 * Joins Hub's project list, both studio gateways, saved endpoints and the links file into one map
 * (ADR 042). Read-only on the studio: the saved Code Control catalog is used, so nothing is started.
 */
export const processGetSystemMap = async (): Promise<SystemMapData> => {
  const config = readMapConfig();
  const { links, checkedAgainstCodeOn } = readMapLinks();
  const code = readCodeEndpoints();
  const lastSeen = readLastSeenEndpoints();
  const favorites = new Set(processGetUiPreferences().favoriteProjectIds);
  const [{ projects, repos }, studio] = await Promise.all([
    processListProjects({ liveProbe: true, preferCachedCatalog: true }),
    fetchStudioState(),
  ]);

  const known = {
    ...code.projects,
    ...Object.fromEntries(Object.entries(lastSeen).map(([id, saved]) => [id, saved.items])),
  };
  const live = buildLiveEndpoints(studio, known);
  const fetchedAt = studio.exposedCatalog?.fetchedAt ?? new Date().toISOString();
  if (Object.keys(live).length > 0) {
    const seenNow = Object.fromEntries(Object.entries(live).map(([id, items]) => [id, { seenAt: fetchedAt, items }]));
    writeLastSeenEndpoints({ ...lastSeen, ...seenNow });
  }

  const registeredIds = studio.registered ? new Set(studio.registered.map((row) => row.id)) : null;
  const liveErrors = new Map((studio.exposedCatalog?.errors ?? []).map((row) => [row.projectId, row.error]));
  const mainIds = new Set(config.mainProjectIds);

  const buildProject = async (
    base: Pick<SystemMapProject, 'id' | 'name' | 'description' | 'origin'>,
    projectRepos: HubProjectRepo[],
    card?: HubProject,
  ): Promise<SystemMapProject> => {
    const { id } = base;
    const isRegistered = registeredIds ? registeredIds.has(id) : null;
    const hasDispatcher = isRegistered === true || projectRepos.some((repo) => repo.role === 'dispatcher');
    const lastCommitAt = await readNewestCommit(projectRepos);
    return {
      ...base,
      isMain: mainIds.has(id),
      lastCommitAt,
      hasDispatcher,
      isRegistered,
      repos: projectRepos.map((repo) => ({
        role: repo.role,
        repoName: repo.repoName,
        repoUrl: repo.repoUrl ?? null,
        onThisMac: repo.dirExists === true,
      })),
      studioServices: studio.runtimeServices
        .filter((row) => row.projectId === id)
        .map((row) => ({
          tier: row.tier,
          status: row.runtimeStatus,
          error: row.runtimeStatus === 'healthy' ? null : firstLine(row.lastError),
        })),
      thisMac: {
        api: card?.hookStatus === 'api_running' || card?.hookStatus === 'ready',
        web: card?.hookStatus === 'web_running' || card?.hookStatus === 'ready',
        storage: card?.storageRunning === true,
      },
      endpoints: resolveEndpointList({
        hasDispatcher,
        live: live[id],
        liveFetchedAt: fetchedAt,
        lastSeen: lastSeen[id],
        fromCode: code.projects[id],
        readFromCodeAt: code.readFromCodeAt,
        liveError: liveErrors.get(id) ?? null,
      }),
    };
  };

  const hubEntries = mergeDuplicateProjects(
    projects.map((project) => ({ project, repos: repos.filter((repo) => repo.projectId === project.id) })),
    new Set([...favorites, ...(registeredIds ?? [])]),
  );
  const hubIds = new Set(projects.map((project) => project.id));
  const gatewayOnly = (studio.registered ?? []).filter((row) => !hubIds.has(row.id));

  const built = await Promise.all([
    ...hubEntries.map(({ project, repos: projectRepos }) =>
      buildProject(
        { id: project.id, name: project.name, description: project.description, origin: 'hub' },
        projectRepos,
        project,
      ),
    ),
    ...gatewayOnly.map((row) =>
      buildProject({ id: row.id, name: row.name, description: row.description, origin: 'gateway' }, []),
    ),
    ...config.outsideHub.map((row) =>
      buildProject({ id: row.id, name: row.name, description: 'Not in Hub; called by Local Scheduler', origin: 'outside' }, []),
    ),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    linksCheckedOn: checkedAgainstCodeOn,
    gateways: studio.gateways,
    projects: built.sort((a, b) => a.name.localeCompare(b.name)),
    links,
  };
};
