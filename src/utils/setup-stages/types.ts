import type {
  HubLocalConfig,
  HubProjectRepoRole,
  MergedProjectConfig,
  ProjectLocalEntry,
  ProjectRegistryEntry,
} from '../../services/projects/types';
import type { SetupJobStep } from '../../services/terminals/write-job-file';

/** The setup stages, in run order (ADR 040). `handoff` has no run step. */
export const SETUP_STAGE_IDS = ['repos', 'database', 'env', 'gateway', 'verify', 'handoff'] as const;

export type SetupStageId = (typeof SETUP_STAGE_IDS)[number];

/** ready: nothing to do · pending: run would change something · blocked: an earlier stage is not ready · failed: a check failed. */
export type SetupStageStatus = 'ready' | 'pending' | 'blocked' | 'failed';

export type SetupStageCheckStatus = 'pass' | 'warn' | 'fail' | 'pending' | 'skipped';

export type SetupStageCheck = {
  id: string;
  label: string;
  status: SetupStageCheckStatus;
  detail?: string;
};

export type SetupStageProbe = {
  stageId: SetupStageId;
  status: SetupStageStatus;
  summary: string;
  checks: SetupStageCheck[];
  /** Stage that must be ready first, when status is `blocked`. */
  blockedBy?: SetupStageId;
};

/** Everything a stage reads about one project. Built fresh before each stage runs. */
export type SetupStageContext = {
  projectId: string;
  entry: ProjectRegistryEntry;
  localConfig: HubLocalConfig;
  local: ProjectLocalEntry | undefined;
  merged: MergedProjectConfig | null;
  /** Local folder of the first repo with this role, when recorded in hub.local.json. */
  dirFor: (role: HubProjectRepoRole) => string | undefined;
  /** Folder holding the project's repos (parent of any repo dir), when known. */
  projectRoot: string | undefined;
  nvmSh: string;
};

/** How a running stage reports progress into its launcher job (ADR 040). */
export type SetupStageReporter = {
  /** Update one step of the job; `message` also becomes the job's top-level message. */
  step: (stepId: string, patch: Partial<Pick<SetupJobStep, 'status' | 'message'>>, message?: string) => void;
  /** Append a line to the job's debug log (shown as logTail). */
  log: (line: string) => void;
};

/** What every stage folder exports to the orchestrator. Stages never call each other. */
export type SetupStageDefinition = {
  id: SetupStageId;
  label: string;
  probe: (ctx: SetupStageContext) => Promise<SetupStageProbe>;
  /** Steps this stage will report, each tagged with `stageId`. Absent for `handoff`. */
  planSteps?: (ctx: SetupStageContext) => SetupJobStep[];
  /** Runs the stage; throws with a readable message on failure. */
  run?: (ctx: SetupStageContext, reporter: SetupStageReporter) => Promise<void>;
};
