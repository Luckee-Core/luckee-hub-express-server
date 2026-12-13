import type { SetupStageDefinition } from '../../utils/setup-stages';
import { probeHandoff } from './probe-handoff';

/** Stage 6 (ADR 040): how to call the project from the laptop. Read-only; no run step. */
export const handoffStage: SetupStageDefinition = {
  id: 'handoff',
  label: 'Call from your laptop',
  probe: probeHandoff,
};

export { createSetupHandoffRouter } from './router';
