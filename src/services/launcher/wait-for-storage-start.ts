import { isApiRunningAsync } from '../../utils/projects/port-probes-async';
import { getSession } from '../terminals/session-registry';

/** How long to wait for Storage to listen before reporting it as still starting. */
const STORAGE_START_WAIT_MS = 45_000;
const POLL_MS = 500;
const TAIL_LINES = 8;

export type StorageStartOutcome =
  | { state: 'listening' }
  | { state: 'starting' }
  | { state: 'exited'; outputTail: string };

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;

const tailOf = (output: string): string =>
  output
    .replace(ANSI, '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '')
    .slice(-TAIL_LINES)
    .join('\n');

/**
 * Waits for a just-spawned Storage terminal to either listen on its port or exit. The terminal
 * record (and its output) is removed when the PTY exits, so output is collected while it runs.
 * Returns `exited` with the last lines of output when the command died (e.g. `git pull` failed),
 * `listening` once the port is up, or `starting` after 45 seconds of neither.
 */
export const waitForStorageStart = async (
  sessionId: string,
  port: number,
  ownerDir: string,
): Promise<StorageStartOutcome> => {
  const session = getSession(sessionId);
  if (!session) return { state: 'exited', outputTail: '' };

  let output = session.getReplay();
  let exited = false;
  const subscription = session.onOutput((data) => {
    output += data;
  });
  const exitSubscription = session.pty.onExit(() => {
    exited = true;
  });

  try {
    const deadline = Date.now() + STORAGE_START_WAIT_MS;
    while (Date.now() < deadline) {
      if (exited) return { state: 'exited', outputTail: tailOf(output) };
      if (await isApiRunningAsync(port, ownerDir)) return { state: 'listening' };
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    return exited ? { state: 'exited', outputTail: tailOf(output) } : { state: 'starting' };
  } finally {
    subscription.dispose();
    exitSubscription.dispose();
  }
};
