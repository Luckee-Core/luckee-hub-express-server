import type { MergedProjectConfig } from '../../services/projects/types';
import {
  getStorageExpressRegistryRepo,
  projectHasExpressRepo,
  shouldStartStorageWithRun,
} from '../projects';
import { getListenerSnapshot, snapshotPortOwnedBy, type ListenerSnapshot } from '../projects/listener-snapshot';
import { findOwnedNextWebUrlAsync } from '../projects/probe-project-live-async';
import { getPreferredApiPort } from '../projects/resolve-project-ports';

const API_PORT_SCAN_START = 3000;
const API_PORT_SCAN_END = 3999;

/**
 * Port where this repo's API process is listening (cwd under `expressDir`), if any.
 * Ownership, not an HTTP health call: some APIs' health makes a gateway round trip that
 * exceeds the hub's 0.5 s probe timeout, and a false "down" would restart a running API.
 */
const findOwnedApiPort = (
  snapshot: ListenerSnapshot,
  projectId: string,
  registryApiPort: number,
  expressDir: string,
): number | undefined => {
  const preferred = getPreferredApiPort(projectId, registryApiPort);
  const listening = [...snapshot.cwdsByPort.keys()];
  const candidates = [
    preferred,
    registryApiPort,
    ...listening
      .filter((port) => port >= API_PORT_SCAN_START && port <= API_PORT_SCAN_END)
      .sort((a, b) => a - b),
  ].filter((port, index, all) => port > 0 && all.indexOf(port) === index);
  return candidates.find((port) => snapshotPortOwnedBy(snapshot, port, expressDir));
};

export type ProjectLaunchState = {
  /** True when the project has no API repo or its API process is listening. */
  expressOk: boolean;
  apiPort?: number;
  /** Origin of this project's running Next.js dev server (any port in the 3000–3100 walk). */
  webUrl?: string;
  /** Storage must run locally: `startWithRun` on the storage repo, or the data plane is `direct`. */
  storageNeeded: boolean;
  storageOk: boolean;
};

/**
 * Probe what a launch link needs (ADR 035). Reads only — never starts anything.
 * One async listener snapshot for every check (no per-port sync lsof, ADR 037).
 */
export const probeProjectLaunchState = async (merged: MergedProjectConfig): Promise<ProjectLaunchState> => {
  const entry = merged.registry;
  const snapshot = await getListenerSnapshot({ force: true });

  const hasExpress = projectHasExpressRepo(entry);
  const apiPort =
    hasExpress && merged.expressDir
      ? findOwnedApiPort(snapshot, merged.id, merged.apiPort, merged.expressDir)
      : undefined;
  const expressOk = !hasExpress || apiPort !== undefined;

  const webUrl = merged.webDir ? await findOwnedNextWebUrlAsync(snapshot, merged.webDir) : undefined;

  const storageNeeded = shouldStartStorageWithRun(entry, merged.expressDir);

  let storageOk = true;
  if (storageNeeded) {
    const storageRepo = getStorageExpressRegistryRepo(entry);
    const storagePort = storageRepo?.defaultApiPort ?? 0;
    storageOk = storagePort > 0 && snapshotPortOwnedBy(snapshot, storagePort, merged.storageExpressDir);
  }

  return { expressOk, apiPort, webUrl, storageNeeded, storageOk };
};
