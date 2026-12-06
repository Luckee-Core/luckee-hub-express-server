import type { HubLocalConfig, ProjectLocalEntry, ProjectRegistryEntry } from '../../services/projects/types';
import { toHubProjectId } from '../../services/code-control-catalog/to-hub-project-id';

/**
 * Machine config for a catalog entry (uuid id or legacy kebab key in hub.local.json).
 */
export const resolveProjectLocalEntry = (
  localConfig: HubLocalConfig,
  entry: ProjectRegistryEntry,
): ProjectLocalEntry | undefined => {
  const projects = localConfig.projects ?? {};
  if (projects[entry.id]) {
    return projects[entry.id];
  }
  const legacySlug = toHubProjectId(entry.name);
  if (projects[legacySlug]) {
    return projects[legacySlug];
  }
  const softwareSystemId = entry.codeControl?.softwareSystemId;
  if (softwareSystemId && projects[softwareSystemId]) {
    return projects[softwareSystemId];
  }
  return undefined;
};