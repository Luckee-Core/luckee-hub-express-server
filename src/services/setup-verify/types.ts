import type { SetupStageCheck } from '../../utils/setup-stages';

/** Last verify run for one project, kept in `data/setup-verify/{projectId}.json` (ADR 040). */
export type SetupVerifyResult = {
  projectId: string;
  ranAt: string;
  passed: boolean;
  checks: SetupStageCheck[];
};
