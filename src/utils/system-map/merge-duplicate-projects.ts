import type { HubProject, HubProjectRepo } from '../../services/projects/types';

type ProjectWithRepos = { project: HubProject; repos: HubProjectRepo[] };

const repoKey = (repos: HubProjectRepo[]): string =>
  repos
    .map((repo) => repo.repoName)
    .sort()
    .join('|');

/**
 * Hub can list one system under two ids (`twitterx-manager` and `twitter-x-manager`). Entries with
 * exactly the same repos become one; `preferredIds` (favorites, gateway ids) decides which id is kept.
 */
export const mergeDuplicateProjects = (
  entries: ProjectWithRepos[],
  preferredIds: Set<string>,
): ProjectWithRepos[] => {
  const byRepos = new Map<string, ProjectWithRepos>();
  const result: ProjectWithRepos[] = [];
  for (const entry of entries) {
    const key = repoKey(entry.repos);
    const existing = key ? byRepos.get(key) : undefined;
    if (!existing) {
      if (key) byRepos.set(key, entry);
      result.push(entry);
      continue;
    }
    if (preferredIds.has(entry.project.id) && !preferredIds.has(existing.project.id)) {
      result[result.indexOf(existing)] = entry;
      byRepos.set(key, entry);
    }
  }
  return result;
};
