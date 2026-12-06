import {
  getHubRoot,
  loadProjectCatalog,
  resolveProjectLocalEntry,
  readLocalConfig,
} from '../../utils/projects';
import type { CodeControlCatalogItem } from './types';

const isSetupOnMachine = (
  local: ReturnType<typeof resolveProjectLocalEntry>,
): boolean =>
  !!local &&
  local.enabled !== false &&
  !!(local.webDir || local.expressDir || local.storageExpressDir);

/**
 * Lists Code Control software systems and whether each is set up on this machine.
 */
export const processListCodeControlSystems = async (): Promise<CodeControlCatalogItem[]> => {
  const hubRoot = getHubRoot();
  const { entries } = await loadProjectCatalog(hubRoot);
  const localConfig = readLocalConfig(hubRoot);

  return entries.map((entry) => {
    const local = resolveProjectLocalEntry(localConfig, entry);
    return {
      softwareSystemId: entry.id,
      name: entry.name,
      description: entry.description ?? null,
      isActive: true,
      repoCount: entry.repos.length,
      repoRoles: entry.repos.map((repo) => repo.role),
      hubProjectId: isSetupOnMachine(local) ? entry.id : null,
    };
  });
};