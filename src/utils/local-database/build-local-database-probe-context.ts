import path from 'path';

import {
  getExpressRegistryRepo,
  getStorageExpressRegistryRepo,
} from '../projects';
import type { LocalDatabaseConfig } from '../../services/local-database/types';
import type { MergedProjectConfig, ProjectRegistryEntry } from '../../services/projects/types';
import { buildDatabaseUrl, databaseExists, isPostgresRunning, schemaReady } from './postgres-probes';
import { envConfigured } from './env-database-url';
import { getPostgresConnection } from './get-postgres-connection';
import { resolveDatabaseRepoDir } from './resolve-database-repo-dir';

export type LocalDatabaseProbeContext = {
  entry: ProjectRegistryEntry;
  merged: MergedProjectConfig;
  localDatabase: LocalDatabaseConfig;
  expressEnvPath: string;
  databaseUrl: string;
  postgresRunning: boolean;
  databaseExists: boolean;
  schemaReady: boolean;
  envConfigured: boolean;
};

type BuildLocalDatabaseProbeContextInput = {
  entry: ProjectRegistryEntry;
  merged: MergedProjectConfig;
  localDatabase: LocalDatabaseConfig;
};

/**
 * Build probe flags and paths used by setup step builders and runners.
 */
export const buildLocalDatabaseProbeContext = async ({
  entry,
  merged,
  localDatabase,
}: BuildLocalDatabaseProbeContextInput): Promise<LocalDatabaseProbeContext> => {
  const connection = getPostgresConnection(localDatabase);
  const databaseRepoDir = resolveDatabaseRepoDir(merged, localDatabase);
  const envRepo = localDatabase.envRepo ?? 'express';
  const envRepoEntry =
    envRepo === 'storage-express'
      ? getStorageExpressRegistryRepo(entry)
      : getExpressRegistryRepo(entry);
  const expressEnvPath = envRepoEntry?.repoName
    ? `${envRepoEntry.repoName}/.env`
    : path.basename(databaseRepoDir ?? merged.expressDir ?? 'express') + '/.env';
  const expectedTables = localDatabase.expectedTables ?? [];
  const databaseUrl = buildDatabaseUrl(localDatabase.databaseName, connection);
  const postgresRunning = await isPostgresRunning(connection);
  const dbExists = postgresRunning && (await databaseExists(localDatabase.databaseName, connection));
  const tablesReady =
    dbExists && expectedTables.length > 0
      ? await schemaReady(localDatabase.databaseName, expectedTables, connection)
      : false;
  const envOk =
    !!databaseRepoDir && envConfigured(databaseRepoDir, localDatabase.databaseName);

  return {
    entry,
    merged,
    localDatabase,
    expressEnvPath,
    databaseUrl,
    postgresRunning,
    databaseExists: dbExists,
    schemaReady: tablesReady,
    envConfigured: envOk,
  };
};
