import type { SetupStageDefinition } from '../../utils/setup-stages';
import { probeVerify } from './probe-verify';
import { planVerifySteps, runVerifySteps } from './run-verify-steps';

/** Stage 5 (ADR 040): read-only checks through the main gateway, the way the laptop calls. */
export const verifyStage: SetupStageDefinition = {
  id: 'verify',
  label: 'Verify',
  probe: probeVerify,
  planSteps: planVerifySteps,
  run: runVerifySteps,
};

export { readVerifyResult } from './verify-result-file';
