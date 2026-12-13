import fs from 'fs';
import path from 'path';

import {
  buildDatabaseUrl,
  envConfigured,
  getPostgresConnection,
  isPostgresRunning,
  upsertDatabaseUrlInEnv,
} from '../../utils/local-database';
import { runPostgresInstallStep, runPostgresStartStep } from '../../utils/local-database/run-local-database-step';
import { runNvmShellCommand } from '../../utils/projects/run-nvm-shell-command';
import type { SetupStageContext, SetupStageReporter } from '../../utils/setup-stages';
import type { SetupJobStep } from '../terminals/write-job-file';
import { readStorageMigrationStatus } from './read-storage-migration-status';
import { resolveDatabaseTarget } from './resolve-database-target';

const STEP = {
  postgres: 'database-postgres',
  url: 'database-url',
  migrations: 'database-migrations',
  confirm: 'database-confirm',
} as const;

/** The `database` stage steps (ADR 040). One skipped step when the project has no storage repo. */
export const planDatabaseSteps = (ctx: SetupStageContext): SetupJobStep[] => {
  if (!ctx.entry.repos.some((repo) => repo.role === 'storage')) {
    return [{ id: 'database-none', label: 'Database: no storage repo', status: 'pending', stageId: 'database' }];
  }
  return [
    { id: STEP.postgres, label: 'Postgres running', status: 'pending', stageId: 'database' },
    { id: STEP.url, label: 'DATABASE_URL in storage .env', status: 'pending', stageId: 'database' },
    { id: STEP.migrations, label: 'Apply pending migrations (schema + seeds)', status: 'pending', stageId: 'database' },
    { id: STEP.confirm, label: 'Confirm nothing pending', status: 'pending', stageId: 'database' },
  ];
};

/**
 * Runs the `database` stage (ADR 040): start Postgres if needed, point the storage `.env` at the project
 * database, then run the storage repo's own `npm run db:apply-migrations`, which creates the database
 * and applies pending files in order (storage template ADR 011). Idempotent. Throws on failure.
 */
export const runDatabaseSteps = async (ctx: SetupStageContext, reporter: SetupStageReporter): Promise<void> => {
  const target = resolveDatabaseTarget(ctx);
  if (target === 'no-storage') {
    reporter.step('database-none', { status: 'skipped', message: 'No storage repo' });
    return;
  }
  if (target === 'not-cloned') {
    throw new Error('Storage repo is not cloned yet: run the Repos stage first');
  }
  const connection = getPostgresConnection(target.localDatabase);

  reporter.step(STEP.postgres, { status: 'running' }, 'Checking Postgres...');
  if (await isPostgresRunning(connection)) {
    reporter.step(STEP.postgres, { status: 'skipped', message: 'Already running' });
  } else {
    reporter.log(await runPostgresInstallStep(target.localDatabase));
    const message = await runPostgresStartStep(target.localDatabase);
    reporter.step(STEP.postgres, { status: 'done', message }, message);
  }

  reporter.step(STEP.url, { status: 'running' }, 'Checking DATABASE_URL...');
  if (envConfigured(target.storageDir, target.databaseName)) {
    reporter.step(STEP.url, { status: 'skipped', message: `Already points at ${target.databaseName}` });
  } else {
    const envPath = path.join(target.storageDir, '.env');
    const examplePath = path.join(target.storageDir, '.env.example');
    if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) fs.copyFileSync(examplePath, envPath);
    upsertDatabaseUrlInEnv(target.storageDir, buildDatabaseUrl(target.databaseName, connection));
    reporter.step(STEP.url, { status: 'done', message: `Set to ${target.databaseName}` }, 'DATABASE_URL written');
  }

  reporter.step(STEP.migrations, { status: 'running' }, 'Applying migrations...');
  const result = await runNvmShellCommand({
    cwd: target.storageDir,
    nvmSh: ctx.nvmSh,
    command: 'npm run db:apply-migrations',
    timeoutMs: 10 * 60 * 1000,
    onOutput: (line) => reporter.log(`💾 [setupDatabase] ${line}`),
  });
  if (result.exitCode !== 0) {
    const detail = (result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ');
    throw new Error(`Migrations failed: ${detail || `exit ${result.exitCode}`}`);
  }
  reporter.step(STEP.migrations, { status: 'done', message: 'Applied' }, 'Migrations applied');

  reporter.step(STEP.confirm, { status: 'running' }, 'Confirming migrations...');
  const status = await readStorageMigrationStatus(target.storageDir, ctx.nvmSh);
  if ('error' in status) throw new Error(status.error);
  if (status.pending.length > 0) {
    throw new Error(`Still pending after apply: ${status.pending.join(', ')}`);
  }
  reporter.step(STEP.confirm, { status: 'done', message: `${status.applied.length} applied, none pending` }, 'Database ready');
};
