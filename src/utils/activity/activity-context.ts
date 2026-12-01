import { AsyncLocalStorage } from 'async_hooks';

import type { ActivityOperation } from './types';

/**
 * The operation the current code runs for. Follows `await`s, timers and promise chains started inside
 * `runInOperation`, so deep helpers (port probes, lsof) can record steps without being passed anything.
 */
export const activityContext = new AsyncLocalStorage<ActivityOperation>();

export const runInOperation = <T>(op: ActivityOperation, fn: () => T): T => activityContext.run(op, fn);

export const getCurrentOperation = (): ActivityOperation | undefined => activityContext.getStore();
