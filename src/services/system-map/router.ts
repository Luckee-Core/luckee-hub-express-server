import { Router } from 'express';

import { getMapLayoutHandler } from './routes/get-map-layout-handler';
import { getSystemMapHandler } from './routes/get-system-map-handler';
import { putMapLayoutHandler } from './routes/put-map-layout-handler';

/**
 * System map router (ADR 042): every Luckee moving part, how they connect, and exposed endpoints.
 */
export const createSystemMapRouter = (): Router => {
  const router = Router();
  router.get('/', getSystemMapHandler);
  router.get('/layout', getMapLayoutHandler);
  router.put('/layout', putMapLayoutHandler);
  return router;
};
