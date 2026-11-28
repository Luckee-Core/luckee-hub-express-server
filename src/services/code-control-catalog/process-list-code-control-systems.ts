import { invokeCodeControlOperation } from '../../utils/code-control';
import { getHubRoot, readRegistry } from '../../utils/projects';
import type {
  CodeControlCatalogItem,
  CodeControlSoftwareSystem,
  CodeControlSoftwareSystemRepo,
} from './types';
import { toHubProjectId } from './to-hub-project-id';

/**
 * Lists Code Control software systems with their repos and whether each is already in the hub.
 */
export const processListCodeControlSystems = async (): Promise<CodeControlCatalogItem[]> => {
  const [systems, repos] = await Promise.all([
    invokeCodeControlOperation<CodeControlSoftwareSystem[]>('getAllSoftwareSystems'),
    invokeCodeControlOperation<CodeControlSoftwareSystemRepo[]>('getAllSoftwareSystemRepos'),
  ]);

  const registry = readRegistry(getHubRoot());

  return systems
    .map((system) => {
      const systemRepos = repos.filter((repo) => repo.software_system_id === system.id);
      const linked = registry.find((entry) => entry.codeControl?.softwareSystemId === system.id);
      const byId = registry.find(
        (entry) => !entry.codeControl && entry.id === toHubProjectId(system.name),
      );
      return {
        softwareSystemId: system.id,
        name: system.name,
        description: system.description,
        isActive: system.is_active,
        repoCount: systemRepos.length,
        repoRoles: systemRepos.map((repo) => repo.role ?? 'unknown'),
        hubProjectId: linked?.id ?? byId?.id ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};
