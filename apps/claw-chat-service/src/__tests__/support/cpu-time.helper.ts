// CPU time of this thread. A busy machine stretches wall-clock time many times over; the processor time
// that synchronous work needs stays close to what it was, so a limit on it fails only for slow code.
export function startCpuTimer(): () => number {
  const started = process.threadCpuUsage();
  return () => {
    const { user, system } = process.threadCpuUsage(started);
    return (user + system) / 1000;
  };
}
