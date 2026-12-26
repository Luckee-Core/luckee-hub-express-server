import type { HubProjectRepoRole } from '../projects/types';

export type SystemMapEndpoint = {
  method: string;
  /** Path on the project, without the gateway's `/{projectId}` prefix. */
  path: string;
  summary: string;
  /** Other apps may call it through the app-to-app gateway (:3115). */
  appToApp: boolean;
};

/**
 * Where an endpoint list came from: `live` = the gateway has it now, `last-seen` = saved from an
 * earlier live answer, `code` = the project's migrations, `unknown` = none of those, `none` = no dispatcher.
 */
export type SystemMapEndpointSource = 'live' | 'last-seen' | 'code' | 'unknown' | 'none';

export type SystemMapEndpointList = {
  source: SystemMapEndpointSource;
  /** When the list was read; null for `unknown` and `none`. */
  seenAt: string | null;
  items: SystemMapEndpoint[];
  /** Why the gateway has no live list. */
  note: string | null;
};

export type SystemMapGateway = {
  id: 'main' | 'express';
  name: string;
  url: string | null;
  status: 'up' | 'down';
  error: string | null;
  /** Null when the gateway did not answer. */
  endpointCount: number | null;
};

/** One studio process, as the main gateway reports it. */
export type SystemMapService = {
  tier: string;
  status: string;
  error: string | null;
};

export type SystemMapRepo = {
  role: HubProjectRepoRole;
  repoName: string;
  repoUrl: string | null;
  onThisMac: boolean;
};

export type SystemMapProject = {
  id: string;
  name: string;
  description: string;
  /** `hub`: in Hub's catalog. `gateway`: only registered on the main gateway. `outside`: only called by the scheduler. */
  origin: 'hub' | 'gateway' | 'outside';
  isMain: boolean;
  /** Newest commit in this Mac's copies; null when no repo is checked out here. */
  lastCommitAt: string | null;
  hasDispatcher: boolean;
  /** Registered on the main gateway; null when the gateway did not answer. */
  isRegistered: boolean | null;
  repos: SystemMapRepo[];
  studioServices: SystemMapService[];
  thisMac: { api: boolean; web: boolean; storage: boolean };
  endpoints: SystemMapEndpointList;
};

export type SystemMapLink = {
  id: string;
  from: string;
  to: string;
  /** `app` = one app calls another. `manages` = starts it or triggers its jobs. */
  kind: 'app' | 'manages';
  via: 'main' | 'express' | 'direct';
  /** `METHOD /path` on the target. */
  endpoints: string[];
  /** Files the link was read from. */
  sources: string[];
  note?: string;
};

export type SystemMapData = {
  generatedAt: string;
  linksCheckedOn: string;
  gateways: SystemMapGateway[];
  projects: SystemMapProject[];
  links: SystemMapLink[];
};

export type SystemMapPosition = { x: number; y: number };

export type SystemMapLabel = SystemMapPosition & { id: string; text: string };

export type SystemMapGroup = SystemMapPosition & { id: string; title: string; width: number; height: number };

/** A line the user drew for a connection that does not exist yet. */
export type SystemMapPlannedLink = { id: string; from: string; to: string };

/** Where the boxes, labels and groups are in one view. */
export type SystemMapArrangement = {
  /** Box id → where it was put. Empty = the default arrangement. */
  positions: Record<string, SystemMapPosition>;
  labels: SystemMapLabel[];
  groups: SystemMapGroup[];
};

/** A named selection of projects with its own arrangement. */
export type SystemMapStructure = SystemMapArrangement & { id: string; name: string; projectIds: string[] };

/**
 * Everything the user added to the map. Its own arrangement is for the Main and All views. Real
 * connections are never stored here: they come from `links.json`.
 */
export type SystemMapLayout = SystemMapArrangement & {
  plannedLinks: SystemMapPlannedLink[];
  /** Line id → the text the user gave it. */
  lineLabels: Record<string, string>;
  structures: SystemMapStructure[];
};
