import type { MergedProjectConfig } from '../projects/types';
import type { ListenerSnapshot } from '../../utils/projects/listener-snapshot';
import { snapshotPortOwnedBy } from '../../utils/projects/listener-snapshot';
import { isNextDevServerAsync } from '../../utils/projects/probe-project-live-async';
import { killSession, listSessionRecords } from './session-registry';

/**
 * Kill status-only PTYs whose ports are not this project's process.
 * Ownership comes from one shared listener snapshot (no per-port lsof); web tabs also need a Next.js
 * HEAD answer. Storage tabs are checked against the storage repo, not as a web server.
 */
export const pruneStaleStatusSessions = async (
  merged: MergedProjectConfig,
  snapshot: ListenerSnapshot,
): Promise<void> => {
  for (const record of listSessionRecords()) {
    if (record.projectId !== merged.id || record.kind !== 'status') {
      continue;
    }

    if (record.role === 'scheduler-worker') {
      continue;
    }

    let owned: boolean;
    if (record.role === 'express') {
      owned = !!merged.expressDir && snapshotPortOwnedBy(snapshot, record.port, merged.expressDir);
    } else if (record.role === 'storage-express') {
      owned = !!merged.storageExpressDir && snapshotPortOwnedBy(snapshot, record.port, merged.storageExpressDir);
    } else {
      owned =
        !!merged.webDir &&
        snapshotPortOwnedBy(snapshot, record.port, merged.webDir) &&
        (await isNextDevServerAsync(record.port));
    }

    if (!owned) {
      killSession(record.sessionId);
    }
  }
};
