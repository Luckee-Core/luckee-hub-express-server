import { execFile } from 'child_process';
import { promisify } from 'util';

import { timedAsync } from '../../utils/activity';

const execFileAsync = promisify(execFile);

export type StorageMigrations = {
  migrationFiles: string[];
  expectedTables: string[];
};

const CREATE_TABLE =
  /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?([a-z0-9_]+)"?/gi;

/** Migration files fetched at once (each is one `gh api` call). */
const FETCH_CONCURRENCY = 4;

/** Async `gh`: a slow GitHub call no longer freezes the hub (ADR 037, Issue 5). */
const gh = async (args: string[]): Promise<string> => {
  const { stdout } = await timedAsync('gh', args[args.length - 1], () =>
    execFileAsync('gh', args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 10 * 1024 * 1024 }),
  );
  return stdout;
};

/** Run `worker` over `items`, at most `limit` at a time, keeping input order in the result. */
const mapWithLimit = async <T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(lanes);
  return results;
};

/**
 * Lists `migrations/*.sql` in a storage repo on GitHub and the tables they create,
 * using the machine's `gh` login (works for private repos).
 */
export const fetchStorageMigrations = async (
  githubOrg: string,
  repoName: string,
  migrationsDir: string,
): Promise<StorageMigrations> => {
  const listing = JSON.parse(
    await gh(['api', `repos/${githubOrg}/${repoName}/contents/${migrationsDir}`]),
  ) as { name: string; type: string }[];
  const migrationFiles = listing
    .filter((item) => item.type === 'file' && item.name.endsWith('.sql'))
    .map((item) => item.name)
    .sort();

  const contents = await mapWithLimit(migrationFiles, FETCH_CONCURRENCY, (file) =>
    gh([
      'api',
      '-H',
      'Accept: application/vnd.github.raw',
      `repos/${githubOrg}/${repoName}/contents/${migrationsDir}/${file}`,
    ]),
  );

  const expectedTables: string[] = [];
  for (const sql of contents) {
    for (const match of sql.matchAll(CREATE_TABLE)) {
      const table = match[1].toLowerCase();
      if (!expectedTables.includes(table)) {
        expectedTables.push(table);
      }
    }
  }
  return { migrationFiles, expectedTables };
};
