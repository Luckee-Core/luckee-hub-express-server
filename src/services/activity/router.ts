import { Router } from 'express';

import { getActivityHandler } from './routes/get-activity-handler';
import { getActivitySummaryHandler } from './routes/get-activity-summary-handler';

/**
 * Activity monitor router (ADR 037): hub operations, their timings, and event-loop freezes.
 */
export const createActivityRouter = (): Router => {
  const router = Router();
  router.get('/', getActivityHandler);
  router.get('/summary', getActivitySummaryHandler);
  return router;
};
