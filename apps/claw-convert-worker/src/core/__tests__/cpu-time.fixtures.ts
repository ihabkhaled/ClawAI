/**
 * CPU milliseconds of this thread. A budget on it fails on an algorithm that costs the square of the
 * input, and not on a busy machine, as a wall clock does. It does not see a child process or another
 * thread, so it is only for work that runs here.
 */
export function cpuMs(): number {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}
