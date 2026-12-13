import type { LocalDatabaseConfig } from '../local-database/types';
import { POSTGRES_DEFAULTS } from '../code-control-catalog/catalog-constants';
import type { SetupStageContext } from '../../utils/setup-stages';

export type DatabaseTarget = {
  storageDir: string;
  databaseName: string;
  localDatabase: LocalDatabaseConfig;
};

/**
 * The storage repo and database this project's `database` stage manages (ADR 040), or null when the
 * project has no storage repo. Database name and Postgres commands come from the catalog (ADR 011).
 */
export const resolveDatabaseTarget = (ctx: SetupStageContext): DatabaseTarget | 'no-storage' | 'not-cloned' => {
  const hasStorage = ctx.entry.repos.some((repo) => repo.role === 'storage');
  if (!hasStorage) return 'no-storage';
  const storageDir = ctx.dirFor('storage');
  if (!storageDir) return 'not-cloned';
  const databaseName = ctx.entry.localDatabase?.databaseName ?? ctx.projectId.replace(/-/g, '_');
  const localDatabase: LocalDatabaseConfig = ctx.entry.localDatabase ?? {
    kind: 'postgres',
    databaseName,
    migrationsDir: 'migrations',
    migrationFiles: [],
    envRepo: 'storage-express',
    postgres: POSTGRES_DEFAULTS,
  };
  return { storageDir, databaseName, localDatabase: { ...localDatabase, postgres: localDatabase.postgres ?? POSTGRES_DEFAULTS } };
};
