const GRACE_MS = Number(process.env.HUB_STOP_GRACE_MS ?? 5000);
const POLL_MS = 100;

/**
 * Signals the process group led by `pid` (a PTY child is its own group leader: zsh → npm →
 * nodemon → node all share it). Falls back to the pid alone when it leads no group. Returns false
 * when nothing was there to signal.
 */
const signalGroup = (pid: number, signal: NodeJS.Signals | 0): boolean => {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }
};

/**
 * Stops a dev server's whole process tree: SIGTERM to the group, then SIGKILL to whatever is
 * still alive after the grace period. Killing only the PTY's top process leaves nodemon and the
 * server running and holding the port. Never throws.
 */
export const terminateProcessGroup = async (pid: number, label: string): Promise<void> => {
  if (!Number.isInteger(pid) || pid <= 1) return;
  if (!signalGroup(pid, 'SIGTERM')) return;
  console.log(`📤 [terminals.terminateProcessGroup] SIGTERM process group ${pid} (${label})`);

  const deadline = Date.now() + GRACE_MS;
  while (Date.now() < deadline) {
    if (!signalGroup(pid, 0)) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  if (signalGroup(pid, 'SIGKILL')) {
    console.log(`📤 [terminals.terminateProcessGroup] SIGKILL process group ${pid} (${label})`);
  }
};
