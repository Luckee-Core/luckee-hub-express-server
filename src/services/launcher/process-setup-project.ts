import { processRunSetupStages } from '../project-setup';

export type SetupProjectResult = {
  jobId: string;
};

/**
 * Start async setup (ADR 012, ADR 040): runs every setup stage in order (repos, database, env,
 * gateway, verify) as one launcher job. Kept so POST /api/launcher/projects/:id/setup still works.
 */
export const processSetupProject = async (projectId: string): Promise<SetupProjectResult | { error: string }> =>
  processRunSetupStages(projectId);
