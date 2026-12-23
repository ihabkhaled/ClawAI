/* oxlint-disable security/detect-non-literal-fs-filename -- /proc and a process id of our own */
import { readFileSync } from 'node:fs';

import { KB_PER_MB } from '../constants/visual.constants';

/** Memory a process really holds, native code included; 0 where /proc does not exist. */
export function residentMb(pid: number | undefined): number {
  try {
    const status = readFileSync(`/proc/${String(pid)}/status`, 'utf8');
    return Number(/^VmRSS:\s+(\d+) kB$/mu.exec(status)?.[1] ?? 0) / KB_PER_MB;
  } catch {
    return 0;
  }
}
