import type { SetupStageDefinition } from '../../utils/setup-stages';
import { databaseStage } from '../setup-database';
import { envStage } from '../setup-env';
import { gatewayStage } from '../setup-gateway';
import { handoffStage } from '../setup-handoff';
import { reposStage } from '../setup-repos';
import { verifyStage } from '../setup-verify';

/** Every setup stage in run order (ADR 040). Each lives in its own `src/services/setup-*` folder. */
export const SETUP_STAGES: SetupStageDefinition[] = [reposStage, databaseStage, envStage, gatewayStage, verifyStage, handoffStage];

/** The stages Run all runs: every stage with a run step (handoff has none). */
export const RUNNABLE_SETUP_STAGES = SETUP_STAGES.filter((stage) => stage.run);
