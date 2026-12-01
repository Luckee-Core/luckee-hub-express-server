import fs from 'fs';
import path from 'path';

import { getHubRoot } from '../projects/get-hub-root';
import type { ActivityFreeze, ActivityOperation } from './types';

const MAX_OPERATIONS = 2000;
const MAX_FREEZES = 500;
const RETENTION_DAYS = 14;

const operations = new Map<string, ActivityOperation>();
const freezes: ActivityFreeze[] = [];
const running = new Set<string>();

let writeChain: Promise<void> = Promise.resolve();

export const getActivityDir = (): string => path.join(getHubRoot(), 'data', 'activity');

const dayFile = (date: Date): string =>
  path.join(getActivityDir(), `${date.toISOString().slice(0, 10)}.jsonl`);

/** Append one JSON line without blocking the event loop (writes are queued in order). */
const appendLine = (record: Record<string, unknown>): void => {
  const file = dayFile(new Date());
  const line = `${JSON.stringify(record)}\n`;
  writeChain = writeChain
    .then(() => fs.promises.mkdir(path.dirname(file), { recursive: true }))
    .then(() => fs.promises.appendFile(file, line, 'utf8'))
    .catch((error: unknown) => {
      console.warn('⚠️ [activity.store] Failed to persist activity', {
        message: error instanceof Error ? error.message : String(error),
      });
    });
};

const trimOperations = (): void => {
  while (operations.size > MAX_OPERATIONS) {
    const oldest = operations.keys().next().value;
    if (oldest === undefined) break;
    operations.delete(oldest);
    running.delete(oldest);
  }
};

export const addOperation = (op: ActivityOperation): void => {
  operations.set(op.id, op);
  running.add(op.id);
  trimOperations();
};

export const getOperation = (id: string): ActivityOperation | undefined => operations.get(id);

export const countRunningOperations = (): number => running.size;

export const listRunningOperations = (): ActivityOperation[] =>
  [...running].map((id) => operations.get(id)).filter((op): op is ActivityOperation => !!op);

/** Operations that ended at or after `sinceMs` (plus the ones still running). */
export const listOperationsActiveSince = (sinceMs: number): ActivityOperation[] =>
  [...operations.values()].filter(
    (op) => op.status === 'running' || (op.endedAt !== null && Date.parse(op.endedAt) >= sinceMs),
  );

/** Called once when an operation ends: drops it from the running set and persists it. */
export const finishOperation = (op: ActivityOperation): void => {
  running.delete(op.id);
  appendLine({ t: 'op', ...op });
};

export const addFreeze = (freeze: ActivityFreeze): void => {
  freezes.push(freeze);
  if (freezes.length > MAX_FREEZES) freezes.splice(0, freezes.length - MAX_FREEZES);
  appendLine({ t: 'freeze', ...freeze });
};

export const listOperations = (): ActivityOperation[] => [...operations.values()];

export const listFreezes = (): ActivityFreeze[] => [...freezes];

/**
 * Startup: reload today's and yesterday's history so a hub restart (nodemon) keeps the Activity page,
 * and delete files past retention.
 */
export const loadActivityHistory = (): void => {
  const dir = getActivityDir();
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl')).sort();
  } catch {
    return;
  }

  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  for (const name of files) {
    const day = Date.parse(name.replace('.jsonl', ''));
    if (Number.isFinite(day) && day < cutoff) {
      try {
        fs.unlinkSync(path.join(dir, name));
      } catch {
        // ignore
      }
    }
  }

  const recent = files.slice(-2);
  for (const name of recent) {
    let raw = '';
    try {
      raw = fs.readFileSync(path.join(dir, name), 'utf8');
    } catch {
      continue;
    }
    for (const line of raw.split('\n')) {
      if (!line) continue;
      try {
        const { t, ...record } = JSON.parse(line) as { t: string } & Record<string, unknown>;
        if (t === 'op') {
          const op = record as unknown as ActivityOperation;
          operations.delete(op.id);
          operations.set(op.id, op);
        } else if (t === 'freeze') {
          freezes.push(record as unknown as ActivityFreeze);
        }
      } catch {
        // skip a torn line
      }
    }
  }
  trimOperations();
  if (freezes.length > MAX_FREEZES) freezes.splice(0, freezes.length - MAX_FREEZES);
  console.log('✅ [activity.store] Loaded activity history', {
    operations: operations.size,
    freezes: freezes.length,
  });
};
