import type { SetupStageDefinition } from '../../utils/setup-stages';
import { probeDatabase } from './probe-database';
import { planDatabaseSteps, runDatabaseSteps } from './run-database-steps';

/** Stage 2 (ADR 040): Postgres, storage DATABASE_URL, tracked migrations (schema + seeds). */
export const databaseStage: SetupStageDefinition = {
  id: 'database',
  label: 'Database',
  probe: probeDatabase,
  planSteps: planDatabaseSteps,
  run: runDatabaseSteps,
};
