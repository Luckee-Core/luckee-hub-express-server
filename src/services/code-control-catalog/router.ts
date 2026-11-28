import { Router } from 'express';

import { importCodeControlSystemHandler } from './routes/import-code-control-system-handler';
import { listCodeControlSystemsHandler } from './routes/list-code-control-systems-handler';

/**
 * Code Control catalog router (mounted at /api/code-control): browse software systems and add them to the hub.
 */
export const createCodeControlCatalogRouter = (): Router => {
  const router = Router();
  router.get('/software-systems', listCodeControlSystemsHandler);
  router.post('/software-systems/:id/import', importCodeControlSystemHandler);
  return router;
};
