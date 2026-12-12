import type { ProjectLocalEntry, ProjectRegistryEntry } from '../../services/projects/types';
import { timedAsync } from '../activity';
import {
  getExpressRegistryRepo,
  getStorageExpressRegistryRepo,
  projectHasExpressRepo,
  projectHasNextjsRepo,
  projectHasStorageExpressRepo,
} from './get-registry-repo';
import { getListenerSnapshot, snapshotPortOwnedBy, snapshotPortsInRange } from './listener-snapshot';
import type { ListenerSnapshot } from './listener-snapshot';
import { getPreferredApiPort } from './resolve-project-ports';
import { WEB_PORT_WALK_END, WEB_PORT_WALK_START } from './wait-for-project-ready';

/** Next.js HEAD probe timeout. Async, so a slow dev server only delays its own project. */
const NEXT_HEAD_TIMEOUT_MS = 2000;

export type ProjectLiveResult = {
  apiPort?: number;
  storageRunning: boolean;
  webUrl?: string;
};

/**
 * Async HEAD: true when a Next.js dev server answers on the port. Never blocks the event loop.
 * Accepts `X-Powered-By: Next.js` or Next's router `Vary` header (`next-router-state-tree`), which Next sends on
 * every App Router response, redirects included: apps with `poweredByHeader: false` (security hardening) send no
 * X-Powered-By, and Play waited for them forever.
 */
export const isNextDevServerAsync = async (port: number): Promise<boolean> => {
  try {
    const response = await timedAsync(
      'Next.js HEAD',
      `:${port}`,
      () =>
        fetch(`http://127.0.0.1:${port}`, {
          method: 'HEAD',
          redirect: 'manual',
          signal: AbortSignal.timeout(NEXT_HEAD_TIMEOUT_MS),
        }),
      'http',
    );
    const poweredBy = (response.headers.get('x-powered-by') ?? '').toLowerCase();
    const vary = (response.headers.get('vary') ?? '').toLowerCase();
    return poweredBy.includes('next.js') || vary.includes('next-router-state-tree');
  } catch {
    return false;
  }
};

const resolveApiPort = (
  snapshot: ListenerSnapshot,
  registry: ProjectRegistryEntry,
  local: ProjectLocalEntry,
): number | undefined => {
  const registryApiPort = getExpressRegistryRepo(registry)?.defaultApiPort ?? 0;
  const preferred = getPreferredApiPort(registry.id, registryApiPort);
  if (preferred > 0 && snapshotPortOwnedBy(snapshot, preferred, local.expressDir)) {
    return preferred;
  }
  if (
    registryApiPort > 0 &&
    registryApiPort !== preferred &&
    snapshotPortOwnedBy(snapshot, registryApiPort, local.expressDir)
  ) {
    return registryApiPort;
  }
  return undefined;
};

/** First Next.js dev server in the web port range whose listener cwd is under `webDir`. */
export const findOwnedNextWebUrlAsync = async (
  snapshot: ListenerSnapshot,
  webDir?: string,
): Promise<string | undefined> => {
  // Only HEAD ports whose listener cwd belongs to this repo (in-memory check, no lsof per port).
  const owned = snapshotPortsInRange(snapshot, WEB_PORT_WALK_START, WEB_PORT_WALK_END).filter(
    (port) => snapshotPortOwnedBy(snapshot, port, webDir),
  );
  for (const port of owned) {
    if (await isNextDevServerAsync(port)) {
      return `http://localhost:${port}`;
    }
  }
  return undefined;
};

/**
 * Non-blocking live probe (API / storage / web running) from one shared listener snapshot.
 * Same rules as the sync checks in probeProjectStatus.
 */
export const probeProjectLiveAsync = async (
  registry: ProjectRegistryEntry,
  local: ProjectLocalEntry,
): Promise<ProjectLiveResult> => {
  const snapshot = await getListenerSnapshot();

  const apiPort = projectHasExpressRepo(registry)
    ? resolveApiPort(snapshot, registry, local)
    : undefined;

  const storagePort = getStorageExpressRegistryRepo(registry)?.defaultApiPort ?? 0;
  const storageRunning =
    !projectHasStorageExpressRepo(registry) ||
    (storagePort > 0 && snapshotPortOwnedBy(snapshot, storagePort, local.storageExpressDir));

  const webUrl = projectHasNextjsRepo(registry)
    ? await findOwnedNextWebUrlAsync(snapshot, local.webDir)
    : undefined;

  return { apiPort, storageRunning, webUrl };
};
