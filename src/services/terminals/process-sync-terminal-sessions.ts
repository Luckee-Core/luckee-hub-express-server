import path from 'path';

import {
  loadProjectCatalog,
  mergeProjectConfig,
  readLocalConfig,
  resolveProjectLocalEntry,
} from '../../utils/projects';
import { getListenerSnapshot } from '../../utils/projects/listener-snapshot';
import { ensureProjectTerminalSessions } from './ensure-project-terminal-sessions';
import { ensureSchedulerWorkerLogSessions } from './ensure-scheduler-worker-log-sessions';
import { pruneStaleStatusSessions } from './prune-stale-status-sessions';
import { listSessions } from './session-registry';
import type { TerminalSessionInfo } from './types';

/**
 * Restore in-memory PTY sessions and open status tabs for projects already running on configured ports.
 * Takes one fresh async listener snapshot (2 lsof calls) for every project instead of synchronous
 * per-port probes, which froze the hub for 15–45s (ADR 037, Issue 1).
 */
export const processSyncTerminalSessions = async (): Promise<TerminalSessionInfo[]> => {
  console.log('🚀 Syncing terminal sessions with running project ports...');

  const hubRoot = path.resolve(__dirname, '../../..');
  const { entries: registry } = await loadProjectCatalog(hubRoot);
  const localConfig = readLocalConfig(hubRoot);
  const snapshot = await getListenerSnapshot({ force: true });

  for (const entry of registry) {
    const local = resolveProjectLocalEntry(localConfig, entry);
    if (!local || local.enabled === false) {
      continue;
    }

    const merged = mergeProjectConfig(entry, localConfig);
    if (!merged) {
      continue;
    }

    await pruneStaleStatusSessions(merged, snapshot);
    await ensureProjectTerminalSessions({
      entry,
      local,
      localConfig,
      orphan: true,
      snapshot,
    });
  }

  const schedulerWorkerSessions = await ensureSchedulerWorkerLogSessions(hubRoot);
  if (schedulerWorkerSessions.length > 0) {
    console.log('✅ Attached scheduler worker log terminals', {
      count: schedulerWorkerSessions.length,
    });
  }

  const sessions = listSessions();
  console.log(`✅ Terminal sync complete (${sessions.length} session(s))`);
  return sessions;
};
