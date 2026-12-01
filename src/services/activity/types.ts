import type { ActivityFreeze, ActivityKind, ActivityOperation } from '../../utils/activity';

export type ListActivityData = {
  operations: ActivityOperation[];
  freezes: ActivityFreeze[];
  runningCount: number;
  /** Pass back as `since` on the next poll. */
  serverNowMs: number;
};

export type ActivityKindSummary = {
  kind: ActivityKind;
  count: number;
  failures: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  /** Background-poll share of `count`. */
  pollCount: number;
};

export type ActivitySummaryData = {
  windowMs: number;
  kinds: ActivityKindSummary[];
  freezeCount: number;
  freezeTotalMs: number;
  longestFreezeMs: number;
};
