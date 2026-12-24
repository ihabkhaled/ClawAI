import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

function linuxChildren(): Map<number, number[]> {
  const children = new Map<number, number[]>();
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/u.test(entry)) {
      continue;
    }
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
      // "pid (name) state ppid ..." where the name may contain spaces and brackets.
      const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      children.set(parent, [...(children.get(parent) ?? []), Number(entry)]);
    } catch {
      // The process ended while we were reading.
    }
  }
  return children;
}

function signalKill(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
}

/** SIGKILLs a process, everything it started and, when it leads one, its process group. */
export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    const system = process.env['SystemRoot'] ?? String.raw`C:\Windows`;
    spawnSync(path.join(system, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], {
      windowsHide: true,
    });
    return;
  }
  const children = process.platform === 'linux' ? linuxChildren() : new Map<number, number[]>();
  const found = [pid];
  // The list grows while it is walked, so grandchildren are reached too.
  for (const parent of found) {
    found.push(...(children.get(parent) ?? []));
  }
  signalKill(-pid);
  for (const member of found) {
    signalKill(member);
  }
}
