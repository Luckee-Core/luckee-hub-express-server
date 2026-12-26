import fs from 'fs';
import path from 'path';

import type { SystemMapEndpoint, SystemMapLink } from '../../services/system-map/types';
import { getHubRoot } from '../projects';

type MapConfigFile = {
  /** Exactly the projects shown in the default (Main) view. */
  mainProjectIds: string[];
  /** Apps the scheduler calls that are not in Hub. */
  outsideHub: { id: string; name: string }[];
};

type MapLinksFile = { checkedAgainstCodeOn: string; links: SystemMapLink[] };

type CodeEndpointsFile = { readFromCodeAt: string; projects: Record<string, SystemMapEndpoint[]> };

const readJson = <T>(fileName: string): T =>
  JSON.parse(fs.readFileSync(path.join(getHubRoot(), 'data', 'system-map', fileName), 'utf8')) as T;

/** Default-view projects and apps outside Hub (`data/system-map/map-config.json`). */
export const readMapConfig = (): MapConfigFile => readJson<MapConfigFile>('map-config.json');

/** Who calls whom (`data/system-map/links.json`), maintained by hand with the source file of each link. */
export const readMapLinks = (): MapLinksFile => readJson<MapLinksFile>('links.json');

/** Endpoints each project's migrations define, for dispatchers that have never been seen running. */
export const readCodeEndpoints = (): CodeEndpointsFile => readJson<CodeEndpointsFile>('endpoints-from-code.json');
