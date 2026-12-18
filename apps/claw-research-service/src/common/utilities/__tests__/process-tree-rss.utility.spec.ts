/* oxlint-disable security/detect-non-literal-fs-filename -- writes fake /proc files into a temp dir the spec itself creates, never user input */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseProcStat, readProcessTreeRssMb } from '../process-tree-rss.utility';

/** A `/proc/<pid>/stat` line: pid (name) state ppid ... with rss as the 24th field overall. */
function statLine(pid: number, name: string, ppid: number, rssPages: number): string {
  const filler = Array.from({ length: 18 }, () => '0').join(' ');
  return `${String(pid)} (${name}) S ${String(ppid)} ${filler} 0 ${String(rssPages)} 0`;
}

describe('process tree memory', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'proc-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function addProcess(
    pid: number,
    ppid: number,
    rssPages: number,
    name = 'chrome',
  ): Promise<void> {
    await mkdir(path.join(dir, String(pid)));
    await writeFile(path.join(dir, String(pid), 'stat'), statLine(pid, name, ppid, rssPages));
  }

  it('reads the parent and the memory of a stat line whose name holds spaces and brackets', () => {
    expect(parseProcStat(statLine(7, 'Web Content (x)', 3, 256))).toEqual({
      pid: 7,
      ppid: 3,
      rssPages: 256,
    });
  });

  it('sums the root and every descendant, and nothing else', async () => {
    await addProcess(10, 1, 25_600);
    await addProcess(11, 10, 25_600);
    await addProcess(12, 11, 51_200);
    await addProcess(20, 1, 999_999);
    expect(await readProcessTreeRssMb(10, dir)).toBe(400);
  });

  it('reports 0 where there is no /proc', async () => {
    expect(await readProcessTreeRssMb(10, path.join(dir, 'missing'))).toBe(0);
  });
});
