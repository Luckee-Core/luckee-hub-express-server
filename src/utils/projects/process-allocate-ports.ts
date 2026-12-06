import type { HubLocalConfig, HubProjectRepoRole, MergedProjectConfig, ProjectPortLeases } from '../../services/projects/types';
import { readCodeControlGatewayConfig } from '../code-control/read-code-control-gateway-config';
import { getHubRoot } from './get-hub-root';
import { freshSnapshot, findFirstFreePortInSnapshot } from './port-probes-async';
import { snapshotPortOwnedBy } from './listener-snapshot';
import { readLocalConfig } from './read-local-config';
import { resolveProjectLocalEntry } from './resolve-project-local-entry';
import { writeLocalConfig } from './write-local-config';

const HUB_WEB_PORT = 3000;
const HUB_EXPRESS_PORT = 3001;
const STUDIO_GATEWAY_PORT = 3010;
const MIN_PROJECT_PORT = 3002;

const isLoopbackGateway = (): boolean => {
  const config = readCodeControlGatewayConfig();
  if ('error' in config) {
    return false;
  }
  try {
    const host = new URL(config.gatewayUrl).hostname;
    return host === '127.0.0.1' || host === 'localhost';
  } catch {
    return false;
  }
};

const reservedSystemPorts = (): Set<number> => {
  const reserved = new Set([HUB_WEB_PORT, HUB_EXPRESS_PORT]);
  if (isLoopbackGateway()) {
    reserved.add(STUDIO_GATEWAY_PORT);
  }
  return reserved;
};

const leasedPortsOtherProjects = (
  localConfig: HubLocalConfig,
  projectId: string,
): Set<number> => {
  const taken = new Set<number>();
  for (const [id, project] of Object.entries(localConfig.projects ?? {})) {
    if (id === projectId) {
      continue;
    }
    for (const port of Object.values(project.ports ?? {})) {
      if (typeof port === 'number' && port > 0) {
        taken.add(port);
      }
    }
  }
  return taken;
};

const pickPort = (
  snapshot: Awaited<ReturnType<typeof freshSnapshot>>,
  preferred: number | undefined,
  ownerDir: string | undefined,
  reserved: Set<number>,
  leasedElsewhere: Set<number>,
  avoid: number[],
): number => {
  const blocked = new Set([...reserved, ...leasedElsewhere, ...avoid]);
  if (
    preferred &&
    preferred > 0 &&
    !blocked.has(preferred) &&
    (!snapshot.cwdsByPort.has(preferred) || snapshotPortOwnedBy(snapshot, preferred, ownerDir))
  ) {
    return preferred;
  }
  return findFirstFreePortInSnapshot(snapshot, MIN_PROJECT_PORT, 400, [...blocked]);
};

export type AllocatePortsInput = {
  merged: MergedProjectConfig;
  roles: HubProjectRepoRole[];
  hubRoot?: string;
};

export type AllocatePortsResult = {
  leases: ProjectPortLeases;
  apiPort: number;
  webPortStart: number;
  storagePort: number;
  apiUrl: string;
};

/**
 * Assign loopback ports for one Play before any process binds; persists leases in hub.local.json.
 */
export const processAllocatePorts = async (
  input: AllocatePortsInput,
): Promise<AllocatePortsResult> => {
  const hubRoot = input.hubRoot ?? getHubRoot();
  const localConfig = readLocalConfig(hubRoot);
  const entry = input.merged.registry;
  const local = resolveProjectLocalEntry(localConfig, entry) ?? input.merged.local;
  const existingLeases = local?.ports ?? {};
  const snapshot = await freshSnapshot();
  const reserved = reservedSystemPorts();
  const isStudioGateway = entry.id === 'on-device-dispatcher';
  if (isStudioGateway) {
    reserved.delete(STUDIO_GATEWAY_PORT);
  }
  const leasedElsewhere = leasedPortsOtherProjects(localConfig, entry.id);
  const avoid: number[] = [];
  const leases: ProjectPortLeases = { ...existingLeases };

  const roleOwnerDir = (role: HubProjectRepoRole): string | undefined => {
    if (role === 'storage') {
      return input.merged.storageExpressDir;
    }
    if (role === 'express' || role === 'dispatcher') {
      return input.merged.expressDir ?? input.merged.dispatcherDir;
    }
    if (role === 'web' || role === 'console' || role === 'dispatcher-web') {
      return input.merged.webDir;
    }
    return undefined;
  };

  for (const role of input.roles) {
    const preferred =
      role === 'storage'
        ? existingLeases.storage
        : role === 'express'
          ? isStudioGateway
            ? STUDIO_GATEWAY_PORT
            : existingLeases.express
          : role === 'web' || role === 'console'
            ? existingLeases.web
            : role === 'dispatcher'
              ? existingLeases.dispatcher
              : role === 'dispatcher-web'
                ? existingLeases['dispatcher-web']
                : undefined;

    const port = pickPort(snapshot, preferred, roleOwnerDir(role), reserved, leasedElsewhere, avoid);
    avoid.push(port);

    if (role === 'storage') {
      leases.storage = port;
    } else if (role === 'express') {
      leases.express = port;
    } else if (role === 'web' || role === 'console') {
      leases.web = port;
    } else if (role === 'dispatcher') {
      leases.dispatcher = port;
    } else if (role === 'dispatcher-web') {
      leases['dispatcher-web'] = port;
    }
  }

  const nextProjects = {
    ...(localConfig.projects ?? {}),
    [entry.id]: {
      ...(localConfig.projects?.[entry.id] ?? local ?? {}),
      ports: leases,
    },
  };
  writeLocalConfig(hubRoot, { ...localConfig, projects: nextProjects });

  const apiPort = leases.express ?? input.merged.apiPort;
  const webPortStart = leases.web ?? input.merged.webPortStart;
  const storagePort = leases.storage ?? 0;

  return {
    leases,
    apiPort,
    webPortStart,
    storagePort,
    apiUrl: `http://127.0.0.1:${apiPort}`,
  };
};