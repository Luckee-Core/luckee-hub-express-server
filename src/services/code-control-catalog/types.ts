/** Code Control `software_systems` row (fields the hub reads). */
export type CodeControlSoftwareSystem = {
  id: string;
  customer_id: string | null;
  name: string;
  description: string | null;
  is_active: boolean;
  setup_preset_key?: string | null;
  /** Loopback ports Code Control assigned for the project dispatcher (null until its first Dispatcher delivery). */
  dispatcher_port?: number | null;
  dispatcher_storage_port?: number | null;
  dispatcher_api_port?: number | null;
  dispatcher_web_port?: number | null;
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

/** One row in the Add from Code Control list. */
export type CodeControlCatalogItem = {
  softwareSystemId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  repoCount: number;
  repoRoles: string[];
  /** Hub project id when this system is already in the registry. */
  hubProjectId: string | null;
};

export type ImportCodeControlSystemResult = {
  projectId: string;
  created: boolean;
  repoNames: string[];
  /** Repos Code Control lists that the hub cannot run (unknown roles), plus other notes. */
  warnings: string[];
};
