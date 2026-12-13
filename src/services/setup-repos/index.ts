import type { SetupStageDefinition } from '../../utils/setup-stages';
import { probeRepos } from './probe-repos';
import { planReposSteps, runReposSteps } from './run-repos-steps';

/** Stage 1 (ADR 040): clone + install every repo, workspace file, hub.local.json paths. */
export const reposStage: SetupStageDefinition = {
  id: 'repos',
  label: 'Repos',
  probe: probeRepos,
  planSteps: planReposSteps,
  run: runReposSteps,
};
