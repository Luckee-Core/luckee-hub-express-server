/** Code Control `software_systems` row (fields the hub reads). */
export type CodeControlSoftwareSystem = {
  id: string;
  customer_id: string | null;
  name: string;
  description: string | null;
  is_active: boolean;
  setup_preset_key?: string | null;
};

/** Code Control `software_system_repos` row (fields the hub reads). */
export type CodeControlSoftwareSystemRepo = {
  id: string;
  software_system_id: string;
  repo_type: string | null;
  role: string | null;
  name: string;
  repo_url: string;
};

/** One row in GET /api/code-control/software-systems. */
export type CodeControlCatalogItem = {
  softwareSystemId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  repoCount: number;
  repoRoles: string[];
  /** Hub project id: the curated id when already in the hub, else the kebab slug it would get. */
  hubProjectId: string;
  /** Listed in data/hub-catalog-ids.json (shown on the projects page). */
  inHub: boolean;
  /** Local checkout paths exist in hub.local.json. */
  setUpOnMachine: boolean;
};

/** Outcome of POST /api/code-control/software-systems/:id/add. */
export type AddCodeControlSystemResult =
  | { kind: 'added'; hubProjectId: string }
  | { kind: 'already_in_hub'; hubProjectId: string }
  | { kind: 'not_found' }
  | { kind: 'invalid'; error: string };
