import { Router } from 'express';

import { listCodeControlSystemsHandler } from './routes/list-code-control-systems-handler';

/**
 * Code Control catalog router (mounted at /api/code-control).
 */
export const createCodeControlCatalogRouter = (): Router => {
  const router = Router();
  router.get('/software-systems', listCodeControlSystemsHandler);
  return router;
};