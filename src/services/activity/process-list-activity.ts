import { listFreezes, listOperations, listRunningOperations } from '../../utils/activity';
import type { ListActivityData } from './types';

const MAX_RETURNED = 500;

/**
 * Operations changed after `sinceMs` (all recent ones when 0), newest first, plus freezes since then.
 * Memory only, so it answers instantly whenever the event loop is free.
 */
export const processListActivity = (sinceMs: number): ListActivityData => {
  const serverNowMs = Date.now();
  const operations = listOperations()
    .filter((op) => op.updatedAtMs > sinceMs)
    .sort((a, b) => b.startedAtMs - a.startedAtMs)
    .slice(0, MAX_RETURNED);
  const freezes = listFreezes().filter((freeze) => freeze.atMs + freeze.durationMs > sinceMs);
  return { operations, freezes, runningCount: listRunningOperations().length, serverNowMs };
};
