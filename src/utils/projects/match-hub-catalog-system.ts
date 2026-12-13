import { toHubProjectId } from '../../services/code-control-catalog/to-hub-project-id';
import type {
  CodeControlSoftwareSystem,
  CodeControlSoftwareSystemRepo,
} from '../../services/code-control-catalog/types';

/** Attached to many Code Control systems; it belongs to the on-device-dispatcher project only. */
const SHARED_GATEWAY_REPO = 'on-device-dispatcher-express-server';

export type MatchedHubCatalogSystem = {
  system: CodeControlSoftwareSystem;
  repos: CodeControlSoftwareSystemRepo[];
};

/**
 * Pick the Code Control system for one curated hub id.
 * Names often differ from the hub id (Code Generator → code-control, Extract Text From PDF → extract-text).
 */
export const matchHubCatalogSystem = (
  hubId: string,
  systems: CodeControlSoftwareSystem[],
  repos: CodeControlSoftwareSystemRepo[],
): MatchedHubCatalogSystem | null => {
  let best: MatchedHubCatalogSystem & { score: number } | null = null;

  for (const system of systems) {
    if (system.is_active === false) {
      continue;
    }
    const systemRepos = repos.filter((repo) => repo.software_system_id === system.id);
    const ownRepos = systemRepos.filter(
      (repo) => hubId === 'on-device-dispatcher' || repo.name !== SHARED_GATEWAY_REPO,
    );
    const slug = toHubProjectId(system.name);
    // A system whose own id extends this one ("my-bookkeeping-agent-console" for "my-bookkeeping-agent")
    // is a separate project: its repos share the prefix but must not count as this project's.
    const isLongerSibling = slug !== hubId && slug.startsWith(`${hubId}-`);
    const prefixHits = isLongerSibling
      ? 0
      : ownRepos.filter((repo) => repo.name === hubId || repo.name.startsWith(`${hubId}-`)).length;

    let score = 0;
    if (slug === hubId && ownRepos.length > 0) {
      score = 1000 + ownRepos.length;
    } else if (prefixHits > 0) {
      score = 500 + prefixHits;
    } else if (slug === hubId) {
      score = 100;
    }
    if (score === 0 || (best && score <= best.score)) {
      continue;
    }
    best = {
      system,
      repos: ownRepos.length > 0 ? ownRepos : systemRepos,
      score,
    };
  }

  if (!best) {
    return null;
  }
  return { system: best.system, repos: best.repos };
};