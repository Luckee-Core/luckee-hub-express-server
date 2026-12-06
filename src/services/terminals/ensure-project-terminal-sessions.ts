import fs from 'fs';

import type { ProjectLocalEntry, ProjectRegistryEntry } from '../projects/types';
import {
  getStorageExpressRegistryRepo,
  mergeProjectConfig,
  projectHasExpressRepo,
  projectHasNextjsRepo,
  projectHasStorageExpressRepo,
} from '../../utils/projects';
import type { ListenerSnapshot } from '../../utils/projects/listener-snapshot';
import { snapshotPortOwnedBy } from '../../utils/projects/listener-snapshot';
import { findOwnedNextWebUrlAsync } from '../../utils/projects/probe-project-live-async';
import { hasProjectRole, isRoleSuppressed } from './session-registry';
import { buildRunningStatusPtyCommand, projectDevLogPath, spawnProjectPty } from './spawn-project-pty';
import type { TerminalSessionInfo } from './types';

type EnsureProjectTerminalSessionsInput = {
  entry: ProjectRegistryEntry;
  local: ProjectLocalEntry;
  localConfig: Parameters<typeof mergeProjectConfig>[1];
  /** When true, attach orphan status tabs for ports started outside this hub session. */
  orphan?: boolean;
  /** One listener snapshot shared by the whole sync (ownership checks in memory, no per-port lsof). */
  snapshot: ListenerSnapshot;
};

/**
 * Attach read-only status PTYs for project ports that are already listening.
 */
export const ensureProjectTerminalSessions = async (
  input: EnsureProjectTerminalSessionsInput,
): Promise<TerminalSessionInfo[]> => {
  const merged = mergeProjectConfig(input.entry, input.localConfig);
  if (!merged) {
    return [];
  }

  const spawned: TerminalSessionInfo[] = [];
  const orphan = input.orphan ?? false;
  const reattachLog = (role: string): string | undefined => {
    if (!orphan) {
      return undefined;
    }
    const logPath = projectDevLogPath(input.entry.id, role);
    return fs.existsSync(logPath) ? logPath : undefined;
  };

  if (projectHasExpressRepo(input.entry) && merged.expressDir) {
    const expressHealthy = snapshotPortOwnedBy(input.snapshot, merged.apiPort, merged.expressDir);
    if (
      expressHealthy &&
      !hasProjectRole(input.entry.id, 'express') &&
      !isRoleSuppressed(input.entry.id, 'express')
    ) {
      spawned.push(
        spawnProjectPty({
          projectId: input.entry.id,
          role: 'express',
          label: `${input.entry.name} API`,
          command: buildRunningStatusPtyCommand(
            `${input.entry.name} API`,
            merged.apiPort,
            orphan,
            reattachLog('express'),
          ),
          cwd: merged.expressDir,
          port: merged.apiPort,
          kind: 'status',
        }),
      );
    }
  }

  if (projectHasStorageExpressRepo(input.entry) && merged.storageExpressDir) {
    const storageRepo = getStorageExpressRegistryRepo(input.entry);
    const storagePort = storageRepo?.defaultApiPort ?? 3010;
    const storageHealthy = snapshotPortOwnedBy(input.snapshot, storagePort, merged.storageExpressDir);
    if (
      storageHealthy &&
      !hasProjectRole(input.entry.id, 'storage-express') &&
      !isRoleSuppressed(input.entry.id, 'storage-express')
    ) {
      spawned.push(
        spawnProjectPty({
          projectId: input.entry.id,
          role: 'storage-express',
          label: `${input.entry.name} Storage`,
          command: buildRunningStatusPtyCommand(
            `${input.entry.name} Storage`,
            storagePort,
            orphan,
            reattachLog('storage-express'),
          ),
          cwd: merged.storageExpressDir,
          port: storagePort,
          kind: 'status',
        }),
      );
    }
  }

  if (projectHasNextjsRepo(input.entry) && merged.webDir) {
    const webUrl = await findOwnedNextWebUrlAsync(input.snapshot, merged.webDir);
    if (webUrl && !hasProjectRole(input.entry.id, 'web') && !isRoleSuppressed(input.entry.id, 'web')) {
      const port = Number(new URL(webUrl).port) || merged.webPortStart;
      spawned.push(
        spawnProjectPty({
          projectId: input.entry.id,
          role: 'web',
          label: `${input.entry.name} Web`,
          command: buildRunningStatusPtyCommand(
            `${input.entry.name} Web`,
            port,
            orphan,
            reattachLog('web'),
          ),
          cwd: merged.webDir,
          port,
          kind: 'status',
        }),
      );
    }
  }

  return spawned;
};
