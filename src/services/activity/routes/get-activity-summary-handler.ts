import type { Request, Response } from 'express';

import { processSummarizeActivity } from '../process-summarize-activity';

const DEFAULT_WINDOW_MS = 60 * 60 * 1000;
const MAX_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * GET /api/activity/summary?windowMs= — p50 / p95 per operation kind (ADR 037).
 */
export const getActivitySummaryHandler = (req: Request, res: Response) => {
  const requested = Number(req.query.windowMs ?? DEFAULT_WINDOW_MS);
  const windowMs = Number.isFinite(requested) && requested > 0 ? Math.min(requested, MAX_WINDOW_MS) : DEFAULT_WINDOW_MS;
  return res.status(200).json({ success: true, data: processSummarizeActivity(windowMs) });
};
