import { Router } from 'express';

import { addCodeControlSystemHandler } from './routes/add-code-control-system-handler';
import { listCodeControlSystemsHandler } from './routes/list-code-control-systems-handler';

/**
 * Code Control catalog router (mounted at /api/code-control).
 */
export const createCodeControlCatalogRouter = (): Router => {
  const router = Router();
  router.get('/software-systems', listCodeControlSystemsHandler);
  router.post('/software-systems/:id/add', addCodeControlSystemHandler);
  return router;
};