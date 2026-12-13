import { Router } from 'express';

import { createLocalDatabaseRouter } from '../local-database';
import { createSupabaseConfigRouter } from '../supabase-config';
import { createProjectEnvRouter } from '../project-env';
import { createProjectOverviewRouter } from '../project-overview';
import { createProjectSetupRouter } from '../project-setup';
import { createSetupHandoffRouter } from '../setup-handoff';
import { getHubConfigHandler } from './routes/get-hub-config-handler';
import { listProjectsHandler } from './routes/list-projects-handler';
import { getProjectRuntimeHandler } from './routes/get-project-runtime-handler';
import { pickHubConfigFolderHandler } from './routes/pick-hub-config-folder-handler';
import { putHubConfigHandler } from './routes/put-hub-config-handler';
import { getUiPreferencesHandler } from './routes/get-ui-preferences-handler';
import { putUiPreferencesHandler } from './routes/put-ui-preferences-handler';

/**
 * Projects router factory.
 */
export const createProjectsRouter = (): Router => {
  const router = Router();
  router.get('/', listProjectsHandler);
  router.get('/hub-config', getHubConfigHandler);
  router.put('/hub-config', putHubConfigHandler);
  router.post('/hub-config/pick-folder', pickHubConfigFolderHandler);
  router.get('/ui-preferences', getUiPreferencesHandler);
  router.put('/ui-preferences', putUiPreferencesHandler);
  router.get('/:id/runtime', getProjectRuntimeHandler);
  router.use('/:id/local-database', createLocalDatabaseRouter());
  router.use('/:id/supabase', createSupabaseConfigRouter());
  router.use('/:id/overview', createProjectOverviewRouter());
  router.use('/:id/setup-stages', createProjectSetupRouter());
  router.use('/:id/setup-handoff', createSetupHandoffRouter());
  router.use('/:id', createProjectEnvRouter());
  return router;
};
