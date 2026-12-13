import type { SetupStageDefinition } from '../../utils/setup-stages';
import { probeGateway } from './probe-gateway';
import { planGatewaySteps, runGatewaySteps } from './run-gateway-steps';

/** Stage 4 (ADR 040): main gateway registration through its registration API (gateway ADR 018). */
export const gatewayStage: SetupStageDefinition = {
  id: 'gateway',
  label: 'Main gateway',
  probe: probeGateway,
  planSteps: planGatewaySteps,
  run: runGatewaySteps,
};
