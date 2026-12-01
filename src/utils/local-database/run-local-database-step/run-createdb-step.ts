import { runShellCommand } from '../run-shell-command';
import { validateDatabaseName } from '../validate-database-name';

/**
 * Create a Postgres database with createdb.
 */
export const runCreatedbStep = async (databaseName: string): Promise<string> => {
  if (!validateDatabaseName(databaseName)) {
    throw new Error('Invalid database name');
  }
  await runShellCommand(`createdb "${databaseName}"`);
  return `Database "${databaseName}" created`;
};
