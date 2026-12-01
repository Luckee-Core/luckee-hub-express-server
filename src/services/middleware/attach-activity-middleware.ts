import type { NextFunction, Request, Response } from 'express';

import { classifyRoute, endOperation, runInOperation, startOperation } from '../../utils/activity';
import type { ActivityTrigger } from '../../utils/activity';

const TRIGGERS: ActivityTrigger[] = ['user', 'page-load', 'poll', 'job'];
/** Op ids come from the browser (so its row and ours join); keep them short and boring. */
const OP_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;

/** Never record the Activity page's own polling, health checks or CORS preflights. */
const shouldSkip = (req: Request): boolean =>
  req.method === 'OPTIONS' ||
  !req.path.startsWith('/api/') ||
  req.path.startsWith('/api/activity') ||
  req.path.startsWith('/api/health');

/**
 * Opens one Activity operation per `/api` request and runs the rest of the request inside it, so every
 * timed step below (lsof, curl, probes) lands on this operation (ADR 037).
 */
export const attachActivityMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  if (shouldSkip(req)) {
    next();
    return;
  }

  const headerId = req.header('x-hub-op-id');
  const headerTrigger = req.header('x-hub-trigger') as ActivityTrigger | undefined;
  const { kind, label, projectId } = classifyRoute(req.method, req.path, req.query as Record<string, unknown>);
  const op = startOperation({
    id: headerId && OP_ID_PATTERN.test(headerId) ? headerId : undefined,
    kind,
    label,
    method: req.method,
    path: req.path,
    projectId,
    trigger: headerTrigger && TRIGGERS.includes(headerTrigger) ? headerTrigger : 'user',
  });

  // Capture `{ success: false, error }` bodies so failed rows say why.
  let errorMessage: string | null = null;
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (body && typeof body === 'object' && (body as { success?: unknown }).success === false) {
      const error = (body as { error?: unknown }).error;
      errorMessage = typeof error === 'string' ? error : 'Request failed';
    }
    return originalJson(body);
  }) as Response['json'];

  res.on('finish', () => {
    const failed = res.statusCode >= 400 || errorMessage !== null;
    endOperation(op, { status: failed ? 'failed' : 'ok', httpStatus: res.statusCode, error: errorMessage });
  });
  res.on('close', () => {
    if (!res.writableFinished) {
      endOperation(op, { status: 'failed', error: 'Browser closed the request before the hub answered' });
    }
  });

  runInOperation(op, next);
};
