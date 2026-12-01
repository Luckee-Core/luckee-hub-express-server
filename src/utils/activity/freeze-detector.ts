import { randomUUID } from 'crypto';

import { addFreeze, listOperationsActiveSince } from './activity-store';
import { listBlockingStepsBetween } from './start-operation';

const TICK_MS = 50;
/** A tick this late (beyond its interval) counts as a freeze. */
const FREEZE_THRESHOLD_MS = 200;

let timer: NodeJS.Timeout | null = null;

/** "lsof ×412 (20.6s), curl ×3 (2.1s)" from the blocking steps that overlapped the freeze. */
const describeCause = (startMs: number, endMs: number): string | null => {
  const byName = new Map<string, { count: number; totalMs: number }>();
  for (const step of listBlockingStepsBetween(startMs, endMs)) {
    const entry = byName.get(step.name) ?? { count: 0, totalMs: 0 };
    entry.count += 1;
    entry.totalMs += step.endMs - step.startMs;
    byName.set(step.name, entry);
  }
  if (byName.size === 0) return null;
  return [...byName.entries()]
    .sort((a, b) => b[1].totalMs - a[1].totalMs)
    .slice(0, 3)
    .map(([name, { count, totalMs }]) => `${name} ×${count} (${(totalMs / 1000).toFixed(1)}s)`)
    .join(', ');
};

/**
 * A 50ms timer that notices when it fires late: the event loop was stuck in synchronous work, so the hub
 * answered nothing during that time. Records the freeze, links the operations that overlapped it, and
 * names the blocking commands that caused it.
 */
export const startFreezeDetector = (): void => {
  if (timer) return;
  let last = Date.now();
  timer = setInterval(() => {
    const now = Date.now();
    const lateBy = now - last - TICK_MS;
    last = now;
    if (lateBy < FREEZE_THRESHOLD_MS) return;

    const startMs = now - lateBy;
    const ops = listOperationsActiveSince(startMs).filter((op) => op.startedAtMs <= now);
    for (const op of ops) {
      op.maxFreezeMs = Math.max(op.maxFreezeMs, lateBy);
      op.updatedAtMs = now;
    }
    const cause = describeCause(startMs, now);
    addFreeze({
      id: randomUUID(),
      at: new Date(startMs).toISOString(),
      atMs: startMs,
      durationMs: lateBy,
      opIds: ops.map((op) => op.id),
      cause,
    });
    console.warn(`⚠️ [activity.freeze] Hub event loop frozen ${lateBy}ms`, { cause, ops: ops.map((op) => op.label) });
  }, TICK_MS);
  timer.unref();
};
