import { recordStep } from '../activity';
import type { MergedProjectConfig } from '../../services/projects/types';
import {
  cwdUnderDir,
  getListenerSnapshot,
  snapshotPortOwnedBy,
  snapshotPortsInRange,
  type ListenerSnapshot,
} from './listener-snapshot';
import { findOwnedNextWebUrlAsync, isNextDevServerAsync } from './probe-project-live-async';

/** Next.js dev starts here and walks forward when the port is taken (same as wait-for-project-ready). */
const WEB_PORT_WALK_START = 3000;
const WEB_PORT_WALK_END = 3100;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Non-blocking versions of the start / stop / restart port checks (ADR 037, Issue 3). Everything reads a
 * fresh async listener snapshot (2 `lsof` calls via execFile) instead of synchronous per-port `lsof`, and
 * waits with `await sleep()` instead of `execSync('sleep')`, so the hub keeps answering while it waits.
 */

export const freshSnapshot = (): Promise<ListenerSnapshot> => getListenerSnapshot({ force: true });

/** True when this project's process listens on the port (cwd under `ownerDir`). */
export const isApiRunningAsync = async (port: number, ownerDir?: string): Promise<boolean> =>
  port > 0 && snapshotPortOwnedBy(await freshSnapshot(), port, ownerDir);

/** Port of this repo's Next.js dev server in the 3000–3100 walk, if one is listening. */
export const findOwnedNextPortAsync = async (
  ownerDir?: string,
  snapshot?: ListenerSnapshot,
): Promise<number | undefined> => {
  const url = await findOwnedNextWebUrlAsync(snapshot ?? (await freshSnapshot()), ownerDir);
  if (!url) return undefined;
  const port = Number(new URL(url).port);
  return port > 0 ? port : undefined;
};

export const findOwnedNextWebUrlFresh = async (ownerDir?: string): Promise<string | undefined> =>
  findOwnedNextWebUrlAsync(await freshSnapshot(), ownerDir);

/** First port from `start` with no listener in the snapshot, skipping `avoid`. */
export const findFirstFreePortInSnapshot = (
  snapshot: ListenerSnapshot,
  start: number,
  scanMax = 101,
  avoid: number[] = [],
): number => {
  const blocked = new Set(avoid);
  for (let port = start; port < start + scanMax; port += 1) {
    if (!blocked.has(port) && !snapshot.cwdsByPort.has(port)) return port;
  }
  return start + scanMax;
};

/**
 * SIGTERM this repo's listeners on `port` (cwd under `ownerDir`). Returns how many were signalled.
 * Uses `process.kill` directly: no `kill` subprocess.
 */
export const killPortListenersOwnedByDirAsync = async (port: number, ownerDir: string): Promise<number> => {
  const snapshot = await freshSnapshot();
  let killed = 0;
  for (const listener of snapshot.listenersByPort.get(port) ?? []) {
    if (!listener.cwd || !cwdUnderDir(listener.cwd, ownerDir)) continue;
    try {
      process.kill(listener.pid, 'SIGTERM');
      killed += 1;
    } catch {
      // already gone
    }
  }
  return killed;
};

/** Wait (without blocking) until nothing listens on `port`, or `maxMs` passes. */
export const waitForPortReleaseAsync = async (port: number, maxMs = 3000, intervalMs = 200): Promise<boolean> => {
  const startMs = Date.now();
  const deadline = startMs + maxMs;
  let released = false;
  while (Date.now() < deadline) {
    if (!(await freshSnapshot()).cwdsByPort.has(port)) {
      released = true;
      break;
    }
    await sleep(intervalMs);
  }
  if (!released) released = !(await freshSnapshot()).cwdsByPort.has(port);
  recordStep({
    name: 'wait for port release',
    kind: 'wait',
    detail: `:${port}`,
    startMs,
    endMs: Date.now(),
    blocking: false,
    ok: released,
  });
  return released;
};

/**
 * Same rules as `resolveProjectPortsForRun`, from one snapshot:
 * API stays on the catalog port when it is free or already this project's server; otherwise the first free
 * port from there. Web reuses this repo's running Next.js, else the first free port from 3000.
 */
export const resolveProjectPortsForRunAsync = async (
  merged: MergedProjectConfig,
): Promise<{ apiPort: number; webPortStart: number; apiUrl: string }> => {
  const snapshot = await freshSnapshot();
  const walkLength = WEB_PORT_WALK_END - WEB_PORT_WALK_START + 1;
  const existingWeb = merged.webDir ? await findOwnedNextPortAsync(merged.webDir, snapshot) : undefined;

  const catalogHeldByThisProject =
    merged.apiPort > 0 && snapshotPortOwnedBy(snapshot, merged.apiPort, merged.expressDir);
  const catalogFree =
    merged.apiPort > 0 && !snapshot.cwdsByPort.has(merged.apiPort) && existingWeb !== merged.apiPort;

  let apiPort = catalogHeldByThisProject || catalogFree ? merged.apiPort : 0;

  const webPortStart =
    existingWeb ?? findFirstFreePortInSnapshot(snapshot, WEB_PORT_WALK_START, walkLength, apiPort > 0 ? [apiPort] : []);

  if (apiPort <= 0) {
    const start = merged.apiPort > 0 ? merged.apiPort : 3010;
    // resolveApiPortForRun: this project's API on `start` wins, else `start` if free, else first free after it.
    if (start !== webPortStart && snapshotPortOwnedBy(snapshot, start, merged.expressDir)) {
      apiPort = start;
    } else {
      apiPort = findFirstFreePortInSnapshot(snapshot, start, 20, [webPortStart]);
    }
  }

  return { apiPort, webPortStart, apiUrl: `http://127.0.0.1:${apiPort}` };
};

/** Poll (non-blocking) until this repo's Next.js answers somewhere in the 3000–3100 walk. */
export const waitForOwnedNextWebUrlAsync = async (
  maxSeconds = 120,
  ownerDir?: string,
): Promise<string | undefined> => {
  for (let i = 0; i < maxSeconds; i += 1) {
    const snapshot = await freshSnapshot();
    const owned = snapshotPortsInRange(snapshot, WEB_PORT_WALK_START, WEB_PORT_WALK_END).filter((port) =>
      snapshotPortOwnedBy(snapshot, port, ownerDir),
    );
    for (const port of owned) {
      if (await isNextDevServerAsync(port)) return `http://localhost:${port}`;
    }
    await sleep(1000);
  }
  return undefined;
};
