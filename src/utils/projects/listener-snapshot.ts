import { execFile } from 'child_process';
import path from 'path';
import { promisify } from 'util';

import { timedAsync } from '../activity';

const execFileAsync = promisify(execFile);

/** Reuse one snapshot across a burst of per-project probes. */
const SNAPSHOT_TTL_MS = 1500;
const LSOF_TIMEOUT_MS = 3000;

export type PortListener = { pid: number; cwd: string | null };

export type ListenerSnapshot = {
  /** port → working directories of the processes listening on it */
  cwdsByPort: Map<number, string[]>;
  /** port → each listening pid with its cwd (for stopping a project's own listeners) */
  listenersByPort: Map<number, PortListener[]>;
  takenAt: number;
};

let cached: ListenerSnapshot | null = null;
let inFlight: Promise<ListenerSnapshot> | null = null;

const runLsof = async (args: string[]): Promise<string> => {
  try {
    const { stdout } = await timedAsync('lsof (async)', args.join(' '), () =>
      execFileAsync('lsof', args, {
        encoding: 'utf8',
        timeout: LSOF_TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
      }),
    );
    return stdout;
  } catch (error: unknown) {
    // lsof exits 1 when nothing matches but still prints what it found.
    const stdout = (error as { stdout?: string }).stdout;
    return typeof stdout === 'string' ? stdout : '';
  }
};

const takeSnapshot = async (): Promise<ListenerSnapshot> => {
  const startedAt = Date.now();

  // 1. Every TCP listener: pid + port, one lsof call.
  const listenRaw = await runLsof(['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn']);
  const portsByPid = new Map<string, Set<number>>();
  let pid = '';
  for (const line of listenRaw.split('\n')) {
    if (line.startsWith('p')) {
      pid = line.slice(1);
    } else if (line.startsWith('n') && pid) {
      const match = line.match(/:(\d+)$/);
      if (match) {
        const ports = portsByPid.get(pid) ?? new Set<number>();
        ports.add(Number(match[1]));
        portsByPid.set(pid, ports);
      }
    }
  }

  // 2. Working directory of every listening pid, one lsof call.
  const cwdByPid = new Map<string, string>();
  const pids = [...portsByPid.keys()];
  if (pids.length > 0) {
    const cwdRaw = await runLsof(['-a', '-d', 'cwd', '-p', pids.join(','), '-F', 'pn']);
    let current = '';
    for (const line of cwdRaw.split('\n')) {
      if (line.startsWith('p')) {
        current = line.slice(1);
      } else if (line.startsWith('n') && current) {
        cwdByPid.set(current, line.slice(1));
      }
    }
  }

  const cwdsByPort = new Map<number, string[]>();
  const listenersByPort = new Map<number, PortListener[]>();
  for (const [listenerPid, ports] of portsByPid) {
    const cwd = cwdByPid.get(listenerPid);
    for (const port of ports) {
      const list = cwdsByPort.get(port) ?? [];
      if (cwd && !list.includes(cwd)) {
        list.push(cwd);
      }
      cwdsByPort.set(port, list);
      const listeners = listenersByPort.get(port) ?? [];
      listeners.push({ pid: Number(listenerPid), cwd: cwd ?? null });
      listenersByPort.set(port, listeners);
    }
  }

  console.log('🔍 [projects.listenerSnapshot] Snapshot taken', {
    listeningPorts: cwdsByPort.size,
    pids: pids.length,
    durationMs: Date.now() - startedAt,
  });
  return { cwdsByPort, listenersByPort, takenAt: Date.now() };
};

/**
 * One async view of all TCP listeners (port → cwds), shared by concurrent callers and cached briefly.
 * Replaces per-port sync `lsof` calls that blocked the hub event loop.
 */
export const getListenerSnapshot = async (
  options: { force?: boolean } = {},
): Promise<ListenerSnapshot> => {
  if (!options.force && cached && Date.now() - cached.takenAt < SNAPSHOT_TTL_MS) {
    return cached;
  }
  if (!inFlight) {
    inFlight = takeSnapshot()
      .then((snapshot) => {
        cached = snapshot;
        return snapshot;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
};

export const cwdUnderDir = (cwd: string, dir: string): boolean => {
  const normalizedDir = path.resolve(dir);
  const normalizedCwd = path.resolve(cwd);
  return normalizedCwd === normalizedDir || normalizedCwd.startsWith(`${normalizedDir}${path.sep}`);
};

/**
 * True when something listens on `port` (and, when `ownerDir` is set, its cwd is under that dir).
 * Same rule as the sync `isApiProcessListening`.
 */
export const snapshotPortOwnedBy = (
  snapshot: ListenerSnapshot,
  port: number,
  ownerDir?: string,
): boolean => {
  const cwds = snapshot.cwdsByPort.get(port);
  if (!cwds) {
    return false;
  }
  if (!ownerDir) {
    return true;
  }
  return cwds.some((cwd) => cwdUnderDir(cwd, ownerDir));
};

/** Listening ports in a range, ascending. */
export const snapshotPortsInRange = (
  snapshot: ListenerSnapshot,
  start: number,
  end: number,
): number[] =>
  [...snapshot.cwdsByPort.keys()].filter((port) => port >= start && port <= end).sort((a, b) => a - b);
