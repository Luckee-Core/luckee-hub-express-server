import { execSync } from 'child_process';
import path from 'path';

import { timedAsync, timedSync } from '../activity';

/** Next.js HEAD probe timeout (sync curl — keep short so the hub event loop is not held). */
const PROBE_CURL_MAX_SECONDS = 2;

/**
 * True when something is listening on the TCP port.
 */
export const portListening = (port: number): boolean => {
  try {
    timedSync('lsof', `listening :${port}`, () =>
      execSync(`lsof -iTCP:${port} -sTCP:LISTEN -t`, { stdio: 'ignore' }),
    );
    return true;
  } catch {
    return false;
  }
};

/**
 * TCP ports that currently have a listener. One `lsof` for the whole table.
 */
export const listListeningTcpPorts = (): number[] => {
  try {
    const raw = timedSync('lsof', 'all TCP listeners', () =>
      execSync('lsof -nP -iTCP -sTCP:LISTEN', {
        encoding: 'utf8',
        timeout: 2000,
      }),
    );
    const ports = new Set<number>();
    for (const line of raw.split('\n')) {
      const match = line.match(/:(\d+)\s+\(LISTEN\)/);
      if (match) {
        ports.add(Number(match[1]));
      }
    }
    return [...ports];
  } catch {
    return [];
  }
};

const getListeningPidsOnPort = (port: number): string[] => {
  try {
    const pidRaw = timedSync('lsof', `pids on :${port}`, () =>
      execSync(`lsof -iTCP:${port} -sTCP:LISTEN -t`, {
        encoding: 'utf8',
        timeout: 1000,
      }),
    );
    return [...new Set(pidRaw.trim().split('\n').map((pid) => pid.trim()).filter(Boolean))];
  } catch {
    return [];
  }
};

const cwdOwnedByProjectDir = (cwd: string, projectDir: string): boolean => {
  const normalizedDir = path.resolve(projectDir);
  const normalizedCwd = path.resolve(cwd);
  return (
    normalizedCwd === normalizedDir || normalizedCwd.startsWith(`${normalizedDir}${path.sep}`)
  );
};

const getPidCwd = (pid: string): string | null => {
  try {
    const cwdOut = timedSync('lsof', `cwd of pid ${pid}`, () =>
      execSync(`lsof -a -p ${pid} -d cwd -Fn`, {
        encoding: 'utf8',
        timeout: 1000,
      }),
    );
    const line = cwdOut.split('\n').find((entry) => entry.startsWith('n'));
    if (!line) {
      return null;
    }
    return line.slice(1);
  } catch {
    return null;
  }
};

/**
 * Current working directories of processes listening on the TCP port.
 */
const getListeningProcessCwds = (port: number): string[] => {
  try {
    const pidRaw = timedSync('lsof', `pids on :${port}`, () =>
      execSync(`lsof -iTCP:${port} -sTCP:LISTEN -t`, {
        encoding: 'utf8',
        timeout: 1000,
      }),
    );
    const pids = [...new Set(pidRaw.trim().split('\n').map((pid) => pid.trim()).filter(Boolean))];
    const cwds: string[] = [];
    for (const pid of pids) {
      const cwd = getPidCwd(pid);
      if (cwd) {
        cwds.push(cwd);
      }
    }
    return cwds;
  } catch {
    return [];
  }
};

/**
 * True when a listener on the port has cwd at or under the project directory.
 * If `projectDir` is omitted, ownership is not constrained.
 */
export const portOwnedByDir = (port: number, projectDir?: string): boolean => {
  if (!projectDir) {
    return true;
  }
  const cwds = getListeningProcessCwds(port);
  if (cwds.length === 0) {
    return false;
  }
  return cwds.some((cwd) => cwdOwnedByProjectDir(cwd, projectDir));
};

/**
 * SIGTERM listeners on `port` whose cwd is under `ownerDir`. Returns killed PID count.
 */
export const killPortListenersOwnedByDir = (port: number, ownerDir: string): number => {
  let killed = 0;
  for (const pid of getListeningPidsOnPort(port)) {
    const cwd = getPidCwd(pid);
    if (!cwd || !cwdOwnedByProjectDir(cwd, ownerDir)) {
      continue;
    }
    try {
      timedSync('kill', `TERM ${pid}`, () => execSync(`kill -TERM ${pid}`, { stdio: 'ignore', timeout: 2000 }));
      killed += 1;
    } catch {
      // Process may already be gone.
    }
  }
  return killed;
};

/**
 * Block until nothing listens on `port`, or timeout.
 */
export const waitForPortRelease = (port: number, maxAttempts = 15, intervalMs = 200): boolean => {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (!portListening(port)) {
      return true;
    }
    try {
      timedSync('sleep', `waiting for :${port} to free`, () =>
        execSync(`sleep ${intervalMs / 1000}`, { stdio: 'ignore', timeout: intervalMs + 500 }),
      );
    } catch {
      // ignore
    }
  }
  return !portListening(port);
};

const curlProbe = (args: string): string | null => {
  try {
    return timedSync('curl', args, () =>
      execSync(`curl -fsS --max-time ${PROBE_CURL_MAX_SECONDS} ${args} 2>/dev/null`, {
        encoding: 'utf8',
        timeout: 1000,
      }),
    );
  } catch {
    return null;
  }
};

/**
 * True when an API process is listening on the port (cwd under `ownerDir` when set).
 * A process check from `lsof`, not an HTTP call: an API's health route may do slow dependency
 * checks, and "slow" must never read as "not running" (that started duplicate APIs on the next port).
 */
export const isApiProcessListening = (apiPort: number, ownerDir?: string): boolean =>
  portListening(apiPort) && portOwnedByDir(apiPort, ownerDir);

/** How long one HTTP health call may take before it counts as failed. */
export const API_HEALTH_TIMEOUT_MS = 10_000;

/**
 * One async HTTP health call (any 2xx counts). Does not block the hub event loop.
 */
export const fetchApiHealth = async (apiPort: number, healthPath: string): Promise<boolean> => {
  try {
    const response = await timedAsync(
      'health check',
      `:${apiPort}${healthPath}`,
      () =>
        fetch(`http://127.0.0.1:${apiPort}${healthPath}`, {
          signal: AbortSignal.timeout(API_HEALTH_TIMEOUT_MS),
        }),
      'http',
    );
    return response.ok;
  } catch {
    return false;
  }
};

/**
 * True when Next.js dev server responds on the port (X-Powered-By or Next's router Vary header).
 * When `ownerDir` is set, the listener cwd must belong to that project directory.
 */
export const isNextDevServerOnPort = (port: number, ownerDir?: string): boolean => {
  if (!portListening(port)) {
    return false;
  }
  if (!portOwnedByDir(port, ownerDir)) {
    return false;
  }
  const out = curlProbe(`-I "http://127.0.0.1:${port}"`);
  if (!out) return false;
  const headers = out.toLowerCase();
  // poweredByHeader: false drops X-Powered-By; Next's router Vary header is always there (see isNextDevServerAsync).
  return headers.includes('x-powered-by: next.js') || /^vary:.*next-router-state-tree/m.test(headers);
};

/**
 * Find Next.js URL on the project's assigned web port (default scanMax=1).
 * Do not widen the scan — another hub project's dev server may be listening nearby.
 */
export const findWebUrlOnPorts = (
  webPortStart: number,
  scanMax = 1,
  ownerDir?: string,
): string | undefined => {
  for (let port = webPortStart; port < webPortStart + scanMax; port += 1) {
    if (isNextDevServerOnPort(port, ownerDir)) {
      return `http://localhost:${port}`;
    }
  }
  return undefined;
};
