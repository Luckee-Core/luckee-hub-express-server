import { exec, spawn } from 'child_process';
import { promisify } from 'util';

import { timedAsync } from '../activity';

const execAsync = promisify(exec);

type RunShellCommandOptions = {
  cwd?: string;
  timeoutMs?: number;
  env?: Record<string, string>;
  /** Stream stdout/stderr to the server terminal (for long-running brew commands). */
  inheritOutput?: boolean;
};

/** `brew install …` can take minutes: stream it without holding the event loop. */
const runInherited = (command: string, options?: RunShellCommandOptions): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, {
      shell: true,
      cwd: options?.cwd,
      env: { ...process.env, ...options?.env },
      stdio: 'inherit',
    });
    const timer = options?.timeoutMs
      ? setTimeout(() => {
          child.kill('SIGTERM');
          reject(new Error(`Command timed out after ${options.timeoutMs}ms: ${command}`));
        }, options.timeoutMs)
      : null;
    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code) => {
      if (timer) clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Command failed (exit ${code}): ${command}`));
    });
  });

/**
 * Run a shell command and return trimmed stdout. Async (ADR 037): the hub keeps answering requests
 * while Postgres / brew / psql commands run. Rejects on a non-zero exit, like execSync threw.
 */
export const runShellCommand = (command: string, options?: RunShellCommandOptions): Promise<string> =>
  timedAsync(command.split(' ')[0] ?? 'shell', command.slice(0, 120), async () => {
    if (options?.inheritOutput) {
      await runInherited(command, options);
      return '';
    }
    const { stdout } = await execAsync(command, {
      encoding: 'utf8',
      cwd: options?.cwd,
      timeout: options?.timeoutMs,
      env: { ...process.env, ...options?.env },
      maxBuffer: 10 * 1024 * 1024,
    });
    return (stdout ?? '').trim();
  });

/**
 * Run a shell command; resolve null on failure.
 */
export const runShellCommandQuiet = async (command: string): Promise<string | null> => {
  try {
    return await runShellCommand(command);
  } catch {
    return null;
  }
};
