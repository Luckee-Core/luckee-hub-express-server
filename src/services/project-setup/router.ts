import { Router } from 'express';

import { getSetupStagesHandler } from './routes/get-setup-stages-handler';
import { postRunSetupStagesHandler } from './routes/post-run-setup-stages-handler';

/**
 * Setup stage routes (ADR 040), mounted at /api/projects/:id/setup-stages.
 */
export const createProjectSetupRouter = (): Router => {
  const router = Router({ mergeParams: true });
  router.get('/', getSetupStagesHandler);
  router.post('/run', postRunSetupStagesHandler);
  return router;
};
