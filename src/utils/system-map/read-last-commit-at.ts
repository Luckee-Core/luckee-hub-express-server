import { execFile } from 'child_process';

const CACHE_MS = 10 * 60 * 1000;

const cache = new Map<string, { readAt: number; value: string | null }>();

/** Date of the newest commit checked out in `dir` (null when it is not a git repo). Cached for 10 minutes. */
export const readLastCommitAt = async (dir: string): Promise<string | null> => {
  const cached = cache.get(dir);
  if (cached && Date.now() - cached.readAt < CACHE_MS) {
    return cached.value;
  }
  const value = await new Promise<string | null>((resolve) => {
    execFile('git', ['log', '-1', '--format=%cI'], { cwd: dir, timeout: 5_000 }, (error, stdout) => {
      resolve(error ? null : stdout.trim() || null);
    });
  });
  cache.set(dir, { readAt: Date.now(), value });
  return value;
};
