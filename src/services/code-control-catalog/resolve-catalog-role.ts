import type { HubProjectRepoRole, ProjectRegistryRepoType } from '../projects/types';
import { HUB_KNOWN_REPO_ROLES, ROLE_LAYOUT } from './catalog-constants';

export type ResolvedCatalogRole = {
  role: HubProjectRepoRole;
  repoType: ProjectRegistryRepoType;
  healthPath?: string;
};

/**
 * Code Control often leaves `role` empty. Map a known role, `gateway`, or the repo name
 * onto a hub role so Play can start the checkout.
 */
export const resolveCatalogRole = (
  repoName: string,
  codeControlRole: string | null | undefined,
): ResolvedCatalogRole | null => {
  if (codeControlRole && HUB_KNOWN_REPO_ROLES.has(codeControlRole as HubProjectRepoRole)) {
    const layout = ROLE_LAYOUT.find((item) => item.role === codeControlRole);
    if (!layout) {
      return null;
    }
    return withGatewayHealth(repoName, layout);
  }

  if (codeControlRole === 'gateway') {
    return { role: 'express', repoType: 'express', healthPath: '/api/dispatcher/health' };
  }

  const inferred = inferRoleFromRepoName(repoName);
  if (!inferred || inferred === 'mobile') {
    return null;
  }
  const layout = ROLE_LAYOUT.find((item) => item.role === inferred);
  if (!layout) {
    return null;
  }
  return withGatewayHealth(repoName, layout);
};

const withGatewayHealth = (
  repoName: string,
  layout: { role: HubProjectRepoRole; repoType: ProjectRegistryRepoType; healthPath?: string },
): ResolvedCatalogRole => {
  if (repoName === 'on-device-dispatcher-express-server') {
    return { ...layout, role: 'express', repoType: 'express', healthPath: '/api/dispatcher/health' };
  }
  return layout;
};

const inferRoleFromRepoName = (repoName: string): HubProjectRepoRole | null => {
  const name = repoName.toLowerCase();
  if (name.includes('react-native')) {
    return 'mobile';
  }
  if (name.includes('storage-express') || name.endsWith('-storage-server')) {
    return 'storage';
  }
  if (name.endsWith('-express-dispatcher-server') || name.endsWith('-dispatcher-express-server')) {
    return 'dispatcher';
  }
  if (name.endsWith('-dispatcher-web') || (name.startsWith('on-device-') && name.endsWith('-web'))) {
    return 'dispatcher-web';
  }
  if (name.endsWith('-console')) {
    return 'console';
  }
  if (name.includes('-express-server')) {
    return 'express';
  }
  if (name.endsWith('-web') || name.includes('-web-') || name.endsWith('-open-source')) {
    return 'web';
  }
  return null;
};