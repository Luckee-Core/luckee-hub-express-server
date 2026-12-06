import fs from 'fs';
import path from 'path';

const CREATE_TABLE =
  /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?/gi;

export type StorageMigrationsFromDisk = {
  migrationFiles: string[];
  expectedTables: string[];
};

/**
 * Lists migration SQL beside a cloned storage repo and derives expected table names.
 */
export const readStorageMigrationsFromDisk = (
  storageRepoDir: string,
  migrationsDir = 'migrations',
): StorageMigrationsFromDisk | null => {
  const dir = path.join(storageRepoDir, migrationsDir);
  if (!fs.existsSync(dir)) {
    return null;
  }
  const migrationFiles = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const expectedTables: string[] = [];
  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const match of sql.matchAll(CREATE_TABLE)) {
      const table = match[1].toLowerCase();
      if (!expectedTables.includes(table)) {
        expectedTables.push(table);
      }
    }
  }
  return { migrationFiles, expectedTables };
};