import { execFileSync } from 'child_process';

export type StorageMigrations = {
  migrationFiles: string[];
  expectedTables: string[];
};

const CREATE_TABLE =
  /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?/gi;

const gh = (args: string[]): string =>
  execFileSync('gh', args, { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * Lists `migrations/*.sql` in a storage repo on GitHub and the tables they create,
 * using the machine's `gh` login (works for private repos).
 */
export const fetchStorageMigrations = (
  githubOrg: string,
  repoName: string,
  migrationsDir: string,
): StorageMigrations => {
  const listing = JSON.parse(
    gh(['api', `repos/${githubOrg}/${repoName}/contents/${migrationsDir}`]),
  ) as { name: string; type: string }[];
  const migrationFiles = listing
    .filter((item) => item.type === 'file' && item.name.endsWith('.sql'))
    .map((item) => item.name)
    .sort();

  const expectedTables: string[] = [];
  for (const file of migrationFiles) {
    const sql = gh([
      'api',
      '-H',
      'Accept: application/vnd.github.raw',
      `repos/${githubOrg}/${repoName}/contents/${migrationsDir}/${file}`,
    ]);
    for (const match of sql.matchAll(CREATE_TABLE)) {
      const table = match[1].toLowerCase();
      if (!expectedTables.includes(table)) {
        expectedTables.push(table);
      }
    }
  }
  return { migrationFiles, expectedTables };
};
