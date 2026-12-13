import type { SetupStageDefinition } from '../../utils/setup-stages';
import { probeEnv } from './probe-env';
import { planEnvSteps, runEnvSteps } from './run-env-steps';

/** Stage 3 (ADR 040): hub-owned wiring keys in each repo `.env`; secrets are never written. */
export const envStage: SetupStageDefinition = {
  id: 'env',
  label: 'Environment',
  probe: probeEnv,
  planSteps: planEnvSteps,
  run: runEnvSteps,
};
