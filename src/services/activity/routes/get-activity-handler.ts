import type { Request, Response } from 'express';

import { processListActivity } from '../process-list-activity';

/**
 * GET /api/activity?since=<ms> — operations changed since the last poll, plus freezes (ADR 037).
 * Polled every 2s by the Activity page, so it does not log each request.
 */
export const getActivityHandler = (req: Request, res: Response) => {
  const since = Number(req.query.since ?? 0);
  const data = processListActivity(Number.isFinite(since) && since > 0 ? since : 0);
  return res.status(200).json({ success: true, data });
};
