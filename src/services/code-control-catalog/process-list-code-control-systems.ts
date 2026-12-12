import { invokeCodeControlOperation } from '../../utils/code-control';
import {
  getHubRoot,
  readLocalConfig,
  resolveProjectLocalEntry,
} from '../../utils/projects';
import { buildCatalogEntry } from './build-catalog-entry';
import { findHubIdsBySystemId } from '../../utils/projects/find-hub-ids-by-system-id';
import { readHubCatalogIds } from '../../utils/projects/read-hub-catalog-ids';
import { toHubProjectId } from './to-hub-project-id';
import type {
  CodeControlCatalogItem,
  CodeControlSoftwareSystem,
  CodeControlSoftwareSystemRepo,
} from './types';

const isSetupOnMachine = (
  local: ReturnType<typeof resolveProjectLocalEntry>,
): boolean =>
  !!local &&
  local.enabled !== false &&
  !!(local.webDir || local.expressDir || local.storageExpressDir);

/**
 * Lists every active Code Control software system, flagged when it is already in the hub
 * (data/hub-catalog-ids.json) and when it is set up on this machine.
 */
export const processListCodeControlSystems = async (): Promise<CodeControlCatalogItem[]> => {
  const hubRoot = getHubRoot();
  const [systems, repos] = await Promise.all([
    invokeCodeControlOperation<CodeControlSoftwareSystem[]>('getAllSoftwareSystems'),
    invokeCodeControlOperation<CodeControlSoftwareSystemRepo[]>('getAllSoftwareSystemRepos'),
  ]);
  const hubIdsBySystemId = findHubIdsBySystemId(readHubCatalogIds(hubRoot), systems, repos);
  const localConfig = readLocalConfig(hubRoot);

  return systems
    .filter((system) => system.is_active !== false)
    .map((system) => {
      const systemRepos = repos.filter((repo) => repo.software_system_id === system.id);
      const hubProjectId = hubIdsBySystemId.get(system.id) ?? toHubProjectId(system.name);
      const { entry } = buildCatalogEntry(system, systemRepos, localConfig, hubProjectId);
      return {
        softwareSystemId: system.id,
        name: system.name,
        description: system.description ?? null,
        isActive: true,
        repoCount: systemRepos.length,
        repoRoles: systemRepos.map((repo) => repo.role ?? repo.repo_type ?? 'unknown'),
        hubProjectId,
        inHub: hubIdsBySystemId.has(system.id),
        setUpOnMachine: isSetupOnMachine(resolveProjectLocalEntry(localConfig, entry)),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};
