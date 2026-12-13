import { invokeCodeControlOperation } from '../../utils/code-control';
import { getHubRoot } from '../../utils/projects';
import { addHubCatalogId } from '../../utils/projects/add-hub-catalog-id';
import { findHubIdsBySystemId } from '../../utils/projects/find-hub-ids-by-system-id';
import { readHubCatalogIds } from '../../utils/projects/read-hub-catalog-ids';
import { toHubProjectId } from './to-hub-project-id';
import type {
  AddCodeControlSystemResult,
  CodeControlSoftwareSystem,
  CodeControlSoftwareSystemRepo,
} from './types';

/**
 * Adds one Code Control software system to the hub list (data/hub-catalog-ids.json).
 * Idempotent: a system already in the hub returns its existing hub id.
 */
export const processAddCodeControlSystemToHub = async (
  softwareSystemId: string,
): Promise<AddCodeControlSystemResult> => {
  const system = await invokeCodeControlOperation<CodeControlSoftwareSystem | null>(
    'getSoftwareSystemById',
    [softwareSystemId],
  );
  if (!system || system.is_active === false) {
    return { kind: 'not_found' };
  }

  const hubRoot = getHubRoot();
  // Match against every system, as the list does: with only this one, a hub id it merely shares a repo
  // prefix with ("my-bookkeeping-agent" for "my-bookkeeping-agent-console-*") would claim it.
  const [systems, repos] = await Promise.all([
    invokeCodeControlOperation<CodeControlSoftwareSystem[]>('getAllSoftwareSystems'),
    invokeCodeControlOperation<CodeControlSoftwareSystemRepo[]>('getAllSoftwareSystemRepos'),
  ]);
  const existing = findHubIdsBySystemId(readHubCatalogIds(hubRoot), systems, repos).get(system.id);
  if (existing) {
    return { kind: 'already_in_hub', hubProjectId: existing };
  }

  const hubProjectId = toHubProjectId(system.name);
  if (!hubProjectId) {
    return { kind: 'invalid', error: `Cannot derive a hub id from "${system.name}"` };
  }
  addHubCatalogId(hubRoot, hubProjectId);
  return { kind: 'added', hubProjectId };
};
