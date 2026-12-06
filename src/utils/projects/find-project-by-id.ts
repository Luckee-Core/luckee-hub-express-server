import type { ProjectRegistryEntry } from '../../services/projects/types';
import { toHubProjectId } from '../../services/code-control-catalog/to-hub-project-id';

/**
 * Find a catalog entry by software system uuid, legacy kebab id, or linked codeControl id.
 */
export const findProjectById = (
  catalog: ProjectRegistryEntry[],
  projectId: string,
): ProjectRegistryEntry | undefined =>
  catalog.find(
    (entry) =>
      entry.id === projectId ||
      entry.codeControl?.softwareSystemId === projectId ||
      toHubProjectId(entry.name) === projectId,
  );