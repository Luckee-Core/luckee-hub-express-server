import type {
  HubLocalConfig,
  MergedProjectConfig,
  ProjectRegistryEntry,
} from '../../services/projects/types';
import { getExpressRegistryRepo, getNextjsRegistryRepo } from './get-registry-repo';
import { resolveProjectWorkspaceFile } from './resolve-project-workspace-file';
import { resolveProjectLocalEntry } from './resolve-project-local-entry';

/**
 * Merge registry entry with local project override and hub defaults.
 */
export const mergeProjectConfig = (
  registry: ProjectRegistryEntry,
  localConfig: HubLocalConfig,
): MergedProjectConfig | null => {
  const local = resolveProjectLocalEntry(localConfig, registry);
  if (!local) {
    return null;
  }

  const expressRepo = getExpressRegistryRepo(registry);
  const nextjsRepo = getNextjsRegistryRepo(registry);
  const leasedApi = local.ports?.express ?? expressRepo?.defaultApiPort ?? 0;
  const leasedWeb =
    local.ports?.web ?? local.webPortStart ?? nextjsRepo?.defaultWebPortStart ?? 3000;

  return {
    id: registry.id,
    registry,
    local,
    webDir: local.webDir,
    expressDir: local.expressDir,
    storageExpressDir: local.storageExpressDir,
    dispatcherDir: local.dispatcherDir,
    workspaceFile: resolveProjectWorkspaceFile(local),
    apiPort: leasedApi,
    webPortStart: leasedWeb,
    healthPath: expressRepo?.healthPath ?? '/api/health',
    nvmSh: localConfig.nvmSh ?? `${process.env.HOME}/.nvm/nvm.sh`,
    cursorBin:
      localConfig.cursorBin ??
      '/Applications/Cursor.app/Contents/Resources/app/bin/cursor',
    cursorOpenFlags: localConfig.cursorOpenFlags ?? '--classic --new-window',
  };
};
