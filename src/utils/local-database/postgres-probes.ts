import os from 'os';

import type { PostgresConnection } from './get-postgres-connection';
import { runShellCommandQuiet } from './run-shell-command';
import { validateDatabaseName } from './validate-database-name';

/**
 * Build a local Postgres connection URL for the current user.
 */
export const buildDatabaseUrl = (
  databaseName: string,
  connection: PostgresConnection,
): string => {
  const user = os.userInfo().username;
  return `postgresql://${user}@${connection.host}:${connection.port}/${databaseName}`;
};

/**
 * Check whether Postgres is accepting connections.
 */
export const isPostgresRunning = async (connection: PostgresConnection): Promise<boolean> => {
  const result = await runShellCommandQuiet(
    `pg_isready -h ${connection.host} -p ${connection.port} -q`,
  );
  return result !== null;
};

/**
 * Check whether a logical database exists in the cluster.
 */
export const databaseExists = async (
  databaseName: string,
  connection: PostgresConnection,
): Promise<boolean> => {
  if (!validateDatabaseName(databaseName)) {
    return false;
  }
  const user = os.userInfo().username;
  const out = await runShellCommandQuiet(
    `psql -h ${connection.host} -p ${connection.port} -U ${user} -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='${databaseName}'"`,
  );
  return out === '1';
};

/**
 * Check whether all expected public tables exist.
 */
export const schemaReady = async (
  databaseName: string,
  expectedTables: string[],
  connection: PostgresConnection,
): Promise<boolean> => {
  if (expectedTables.length === 0 || !validateDatabaseName(databaseName)) {
    return false;
  }
  return tablesExist(databaseName, expectedTables, connection);
};

/**
 * Check whether specific public tables exist.
 */
export const tablesExist = async (
  databaseName: string,
  tables: string[],
  connection: PostgresConnection,
): Promise<boolean> => {
  if (tables.length === 0 || !validateDatabaseName(databaseName)) {
    return false;
  }
  const databaseUrl = buildDatabaseUrl(databaseName, connection);
  for (const table of tables) {
    const out = await runShellCommandQuiet(
      `psql "${databaseUrl}" -tAc "SELECT to_regclass('public.${table}') IS NOT NULL"`,
    );
    if (out !== 't') {
      return false;
    }
  }
  return true;
};

/**
 * Poll pg_isready until Postgres accepts connections or timeout elapses.
 */
export const waitForPostgres = async (
  connection: PostgresConnection,
  timeoutMs = 10_000,
  intervalMs = 500,
): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPostgresRunning(connection)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return isPostgresRunning(connection);
};
