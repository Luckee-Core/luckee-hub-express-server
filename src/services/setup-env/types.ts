import type { HubProjectRepoRole } from '../projects/types';

/** The repos whose `.env` the env stage manages (ADR 040). */
export type EnvStageRole = Extract<HubProjectRepoRole, 'storage' | 'dispatcher' | 'express'>;

export type EnvStageRepoPlan = {
  role: EnvStageRole;
  repoName: string;
  dir: string | undefined;
  /** Hub-owned keys and their values, limited to keys the repo's `.env.example` declares. */
  wiring: Record<string, string>;
  /** Keys filled at runtime or by another stage; never reported as missing. */
  managedElsewhere: string[];
};
