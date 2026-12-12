import type {
  CodeControlSoftwareSystem,
  CodeControlSoftwareSystemRepo,
} from '../../services/code-control-catalog/types';
import { matchHubCatalogSystem } from './match-hub-catalog-system';

/**
 * Maps each Code Control system id to the curated hub id that resolves to it.
 * Uses the same matching as the catalog, so renamed systems (Code Generator → code-control) count as in the hub.
 */
export const findHubIdsBySystemId = (
  hubIds: Set<string>,
  systems: CodeControlSoftwareSystem[],
  repos: CodeControlSoftwareSystemRepo[],
): Map<string, string> => {
  const bySystemId = new Map<string, string>();
  for (const hubId of hubIds) {
    const matched = matchHubCatalogSystem(hubId, systems, repos);
    if (matched && !bySystemId.has(matched.system.id)) {
      bySystemId.set(matched.system.id, hubId);
    }
  }
  return bySystemId;
};
