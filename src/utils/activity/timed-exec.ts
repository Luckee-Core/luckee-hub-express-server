import { recordStep } from './start-operation';
import type { ActivityStepKind } from './types';

/**
 * Runs synchronous work (execSync / spawnSync / execFileSync) and records it as a **blocking** step on
 * the current operation. Rethrows whatever `run` throws (e.g. lsof exiting 1 for "no match").
 */
export const timedSync = <T>(name: string, detail: string | undefined, run: () => T): T => {
  const startMs = Date.now();
  let ok = false;
  try {
    const result = run();
    ok = true;
    return result;
  } finally {
    recordStep({ name, kind: 'exec', detail, startMs, endMs: Date.now(), blocking: true, ok });
  }
};

/**
 * Runs async work (execFile, fetch, a wait loop) and records it as a non-blocking step.
 */
export const timedAsync = async <T>(
  name: string,
  detail: string | undefined,
  run: () => Promise<T>,
  kind: ActivityStepKind = 'exec',
): Promise<T> => {
  const startMs = Date.now();
  let ok = false;
  try {
    const result = await run();
    ok = true;
    return result;
  } finally {
    recordStep({ name, kind, detail, startMs, endMs: Date.now(), blocking: false, ok });
  }
};
