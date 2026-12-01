import { listFreezes, listOperations } from '../../utils/activity';
import type { ActivityKind } from '../../utils/activity';
import type { ActivityKindSummary, ActivitySummaryData } from './types';

const percentile = (sorted: number[], p: number): number => {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
};

/**
 * Typical (p50) and slowest-5% (p95) duration per operation kind over the last `windowMs`.
 */
export const processSummarizeActivity = (windowMs: number): ActivitySummaryData => {
  const since = Date.now() - windowMs;
  const finished = listOperations().filter(
    (op) => op.status !== 'running' && op.durationMs !== null && op.startedAtMs >= since,
  );

  const byKind = new Map<ActivityKind, typeof finished>();
  for (const op of finished) {
    const list = byKind.get(op.kind) ?? [];
    list.push(op);
    byKind.set(op.kind, list);
  }

  const kinds: ActivityKindSummary[] = [...byKind.entries()]
    .map(([kind, ops]) => {
      const durations = ops.map((op) => op.durationMs ?? 0).sort((a, b) => a - b);
      return {
        kind,
        count: ops.length,
        failures: ops.filter((op) => op.status === 'failed').length,
        p50Ms: percentile(durations, 50),
        p95Ms: percentile(durations, 95),
        maxMs: durations[durations.length - 1] ?? 0,
        pollCount: ops.filter((op) => op.trigger === 'poll').length,
      };
    })
    .sort((a, b) => b.p95Ms - a.p95Ms);

  const freezes = listFreezes().filter((freeze) => freeze.atMs >= since);
  return {
    windowMs,
    kinds,
    freezeCount: freezes.length,
    freezeTotalMs: freezes.reduce((sum, freeze) => sum + freeze.durationMs, 0),
    longestFreezeMs: freezes.reduce((max, freeze) => Math.max(max, freeze.durationMs), 0),
  };
};
