import fs from 'fs';
import path from 'path';

import { envConfigured, getPostgresConnection, isPostgresRunning } from '../../utils/local-database';
import { blockedStageProbe, summarizeStageChecks } from '../../utils/setup-stages';
import type { SetupStageCheck, SetupStageContext, SetupStageProbe } from '../../utils/setup-stages';
import { readStorageMigrationStatus } from './read-storage-migration-status';
import { resolveDatabaseTarget } from './resolve-database-target';

/**
 * Probes the `database` stage (ADR 040): Postgres running, storage `.env` DATABASE_URL pointing at the
 * project database, and no pending migrations (schema + seeds). Read-only.
 */
export const probeDatabase = async (ctx: SetupStageContext): Promise<SetupStageProbe> => {
  const target = resolveDatabaseTarget(ctx);
  if (target === 'no-storage') {
    return {
      stageId: 'database',
      status: 'ready',
      summary: 'No storage repo: nothing to set up',
      checks: [{ id: 'storage', label: 'Storage repo', status: 'skipped', detail: 'This project has no storage repo' }],
    };
  }
  if (target === 'not-cloned' || !fs.existsSync(path.join(target.storageDir, 'node_modules'))) {
    return blockedStageProbe('database', 'repos', 'Clone and install the storage repo first');
  }

  const checks: SetupStageCheck[] = [];
  const running = await isPostgresRunning(getPostgresConnection(target.localDatabase));
  checks.push({
    id: 'postgres',
    label: 'Postgres',
    status: running ? 'pass' : 'pending',
    detail: running ? 'Accepting connections' : 'Not running',
  });
  const urlReady = envConfigured(target.storageDir, target.databaseName);
  checks.push({
    id: 'database-url',
    label: 'DATABASE_URL',
    status: urlReady ? 'pass' : 'pending',
    detail: urlReady ? `Storage .env points at ${target.databaseName}` : `Storage .env does not point at ${target.databaseName}`,
  });
  if (running && urlReady) {
    const status = await readStorageMigrationStatus(target.storageDir, ctx.nvmSh);
    if ('error' in status) {
      checks.push({ id: 'migrations', label: 'Migrations', status: 'fail', detail: status.error });
    } else {
      checks.push({
        id: 'migrations',
        label: 'Migrations',
        status: status.pending.length === 0 && status.exists ? 'pass' : 'pending',
        detail: !status.exists
          ? `Database ${status.database} does not exist yet`
          : status.pending.length === 0
            ? `${status.applied.length} applied, none pending`
            : `${status.pending.length} pending: ${status.pending.join(', ')}`,
      });
    }
  } else {
    checks.push({ id: 'migrations', label: 'Migrations', status: 'pending', detail: 'Checked once Postgres and DATABASE_URL are ready' });
  }
  return summarizeStageChecks('database', checks, {
    ready: `${target.databaseName} is up to date`,
    pending: `${target.databaseName} needs setup`,
  });
};
