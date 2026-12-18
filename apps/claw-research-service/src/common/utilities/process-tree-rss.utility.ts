/* oxlint-disable security/detect-non-literal-fs-filename -- reads only /proc/<numeric pid>/stat under a fixed root (a test passes a temp dir); no user input reaches a path */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  HEADLESS_BYTES_PER_MB,
  HEADLESS_PROC_PAGE_BYTES,
} from '../constants/headless-fetch.constants';

type ProcStat = { pid: number; ppid: number; rssPages: number };

/** `/proc/<pid>/stat`: the name sits in brackets and may hold spaces, so fields are counted after the last `)`. */
export function parseProcStat(line: string): ProcStat | null {
  const close = line.lastIndexOf(')');
  const pid = Number.parseInt(line, 10);
  if (close < 0 || Number.isNaN(pid)) {
    return null;
  }
  const fields = line
    .slice(close + 2)
    .trim()
    .split(' ');
  // After the name: state(0) ppid(1) ... rss is field 24 overall, so index 21 here.
  const ppid = Number.parseInt(fields[1] ?? '', 10);
  const rssPages = Number.parseInt(fields[21] ?? '', 10);
  return Number.isNaN(ppid) || Number.isNaN(rssPages) ? null : { pid, ppid, rssPages };
}

/**
 * Resident memory, in MB, of a process and every descendant (Chromium's renderers, GPU and utility processes).
 * Linux only; with no `/proc` it reports 0 and the size trigger simply never fires (the page-count one still does).
 */
export async function readProcessTreeRssMb(rootPid: number, procRoot = '/proc'): Promise<number> {
  let entries: string[];
  try {
    entries = await readdir(procRoot);
  } catch {
    return 0;
  }
  const stats = new Map<number, ProcStat>();
  await Promise.all(
    entries
      .filter((name) => /^\d+$/u.test(name))
      .map(async (name) => {
        try {
          const parsed = parseProcStat(await readFile(path.join(procRoot, name, 'stat'), 'utf8'));
          if (parsed !== null) {
            stats.set(parsed.pid, parsed);
          }
        } catch {
          // The process ended between the listing and the read.
        }
      }),
  );
  const inTree = new Set<number>([rootPid]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const stat of stats.values()) {
      if (!inTree.has(stat.pid) && inTree.has(stat.ppid)) {
        inTree.add(stat.pid);
        grew = true;
      }
    }
  }
  let pages = 0;
  for (const pid of inTree) {
    pages += stats.get(pid)?.rssPages ?? 0;
  }
  return Math.round((pages * HEADLESS_PROC_PAGE_BYTES) / HEADLESS_BYTES_PER_MB);
}
