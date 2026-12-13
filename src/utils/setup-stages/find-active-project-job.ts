import { getRunningLaunchJobId } from '../../services/launcher/active-launch-jobs';
import { expireStaleSetupJobs, getActiveSetupJobId } from '../launcher/setup-job';

/**
 * The project's running setup or launch job, if any (ADR 040; the Setup/Run lock ADR 038 describes).
 * Stale setup jobs are expired first.
 */
export const findActiveProjectJob = (projectId: string): { kind: 'setup' | 'launch'; jobId: string } | null => {
  expireStaleSetupJobs(projectId);
  const setupJobId = getActiveSetupJobId(projectId);
  if (setupJobId) return { kind: 'setup', jobId: setupJobId };
  const launchJobId = getRunningLaunchJobId(projectId);
  if (launchJobId) return { kind: 'launch', jobId: launchJobId };
  return null;
};
