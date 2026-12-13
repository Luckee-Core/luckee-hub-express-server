import { Router } from 'express';

import { getSetupHandoffHandler } from './routes/get-setup-handoff-handler';
import { postTryHandoffEndpointHandler } from './routes/post-try-handoff-endpoint-handler';

/**
 * Setup handoff routes (ADR 040), mounted at /api/projects/:id/setup-handoff.
 */
export const createSetupHandoffRouter = (): Router => {
  const router = Router({ mergeParams: true });
  router.get('/', getSetupHandoffHandler);
  router.post('/try', postTryHandoffEndpointHandler);
  return router;
};
