import path from 'path';

import type { HubProjectRepoRole } from '../../services/projects/types';
import { resolveProjectLocalEntry } from '../projects/resolve-project-local-entry';
import { resolveProjectForHub } from '../projects/resolve-project-for-hub';
import { buildProjectRepos } from '../projects/build-project-repos';
import { DEFAULT_GITHUB_ORG } from '../projects';
import type { SetupStageContext } from './types';

/**
 * Builds a stage context from the live catalog and hub.local.json (ADR 040). Returns null when the
 * project is not in the catalog. Call it again before each stage: earlier stages write paths.
 */
export const resolveStageContext = async (projectId: string): Promise<SetupStageContext | null> => {
  const resolved = await resolveProjectForHub(projectId);
  if (!resolved) return null;
  const { entry, localConfig, merged } = resolved;
  const local = resolveProjectLocalEntry(localConfig, entry);
  const repos = buildProjectRepos(entry, local, localConfig.githubOrg ?? DEFAULT_GITHUB_ORG);
  const dirFor = (role: HubProjectRepoRole): string | undefined => repos.find((repo) => repo.role === role)?.localDir;
  const anyDir = repos.find((repo) => repo.localDir)?.localDir;
  return {
    projectId: entry.id,
    entry,
    localConfig,
    local,
    merged,
    dirFor,
    projectRoot: anyDir ? path.dirname(anyDir) : undefined,
    nvmSh: localConfig.nvmSh ?? `${process.env.HOME}/.nvm/nvm.sh`,
  };
};
