import type { DataPlaneConfig } from '../projects/types';
import type { HubProjectRepoRole, ProjectRegistryRepoType } from '../projects/types';

/** How each Code Control repo role runs in the hub, in catalog order. */
export const ROLE_LAYOUT: {
  role: HubProjectRepoRole;
  repoType: ProjectRegistryRepoType;
  healthPath?: string;
}[] = [
  { role: 'storage', repoType: 'storage-express', healthPath: '/api/storage/health' },
  { role: 'express', repoType: 'express', healthPath: '/api/health' },
  { role: 'web', repoType: 'nextjs' },
  { role: 'console', repoType: 'nextjs' },
  { role: 'dispatcher', repoType: 'express', healthPath: '/api/health' },
  { role: 'dispatcher-web', repoType: 'nextjs' },
];

export const HUB_KNOWN_REPO_ROLES = new Set(ROLE_LAYOUT.map((layout) => layout.role));

export const MIGRATIONS_DIR = 'migrations';

export const POSTGRES_DEFAULTS = {
  host: '127.0.0.1',
  port: 5432,
  formula: 'postgresql@16',
  installCommand: 'brew install postgresql@16',
  startCommand: 'brew services start postgresql@16',
  stopCommand: 'brew services stop postgresql@16',
};

export const STANDARD_DATA_PLANE: DataPlaneConfig = {
  modeKey: 'CANONICAL_DATA_ACCESS_MODE',
  options: [
    { id: 'direct', label: 'Direct storage', value: 'direct', keys: ['STORAGE_URL', 'STORAGE_SECRET'] },
    {
      id: 'gateway',
      label: 'Studio gateway',
      value: 'gateway',
      keys: ['MAIN_GATEWAY_URL', 'MAIN_GATEWAY_PROJECT_ID', 'DISPATCHER_GATE_SECRET'],
    },
  ],
};