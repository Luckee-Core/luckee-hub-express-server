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
import {
  canQueueUnloggedRestart,
  checkUnloggedServerRestart,
  queueUnloggedServerRestart,
  type UnloggedServer,
} from './process-auto-restart-unlogged-server';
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

  /**
   * Status tab command for a running server. An orphan with no dev log gets restarted through
   * Run (after a safety check) so its output is saved; `restart` is set when one should be queued.
   */
  const statusTab = async (
    role: UnloggedServer['role'],
    label: string,
    port: number,
    ownerDir: string,
  ): Promise<{ command: string; restart?: UnloggedServer }> => {
    const logPath = reattachLog(role);
    if (!orphan || logPath) {
      return { command: buildRunningStatusPtyCommand(label, port, orphan, logPath) };
    }
    const server: UnloggedServer = { projectId: input.entry.id, role, port, ownerDir };
    let reason: string | undefined;
    if (!canQueueUnloggedRestart(server)) {
      reason = process.env.HUB_AUTO_RESTART_UNLOGGED === '0'
        ? 'auto-restart is turned off (HUB_AUTO_RESTART_UNLOGGED=0)'
        : 'one restart was already tried since the hub started; see the hub log';
    } else {
      const verdict = await checkUnloggedServerRestart(server);
      if (!verdict.safe) reason = verdict.reason;
    }
    return {
      command: buildRunningStatusPtyCommand(label, port, orphan, undefined, reason),
      restart: reason ? undefined : server,
    };
  };

  if (projectHasExpressRepo(input.entry) && merged.expressDir) {
    const expressHealthy = snapshotPortOwnedBy(input.snapshot, merged.apiPort, merged.expressDir);
    if (
      expressHealthy &&
      !hasProjectRole(input.entry.id, 'express') &&
      !isRoleSuppressed(input.entry.id, 'express')
    ) {
      const tab = await statusTab('express', `${input.entry.name} API`, merged.apiPort, merged.expressDir);
      spawned.push(
        spawnProjectPty({
          projectId: input.entry.id,
          role: 'express',
          label: `${input.entry.name} API`,
          command: tab.command,
          cwd: merged.expressDir,
          port: merged.apiPort,
          kind: 'status',
        }),
      );
      if (tab.restart) queueUnloggedServerRestart(tab.restart);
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
      const tab = await statusTab(
        'storage-express',
        `${input.entry.name} Storage`,
        storagePort,
        merged.storageExpressDir,
      );
      spawned.push(
        spawnProjectPty({
          projectId: input.entry.id,
          role: 'storage-express',
          label: `${input.entry.name} Storage`,
          command: tab.command,
          cwd: merged.storageExpressDir,
          port: storagePort,
          kind: 'status',
        }),
      );
      if (tab.restart) queueUnloggedServerRestart(tab.restart);
    }
  }

  if (projectHasNextjsRepo(input.entry) && merged.webDir) {
    const webUrl = await findOwnedNextWebUrlAsync(input.snapshot, merged.webDir);
    if (webUrl && !hasProjectRole(input.entry.id, 'web') && !isRoleSuppressed(input.entry.id, 'web')) {
      const port = Number(new URL(webUrl).port) || merged.webPortStart;
      const tab = await statusTab('web', `${input.entry.name} Web`, port, merged.webDir);
      spawned.push(
        spawnProjectPty({
          projectId: input.entry.id,
          role: 'web',
          label: `${input.entry.name} Web`,
          command: tab.command,
          cwd: merged.webDir,
          port,
          kind: 'status',
        }),
      );
      if (tab.restart) queueUnloggedServerRestart(tab.restart);
    }
  }

  return spawned;
};
