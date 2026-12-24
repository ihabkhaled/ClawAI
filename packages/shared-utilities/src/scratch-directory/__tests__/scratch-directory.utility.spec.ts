import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';

import { createScratchDirectory, sweepScratchDirectories } from '../scratch-directory.utility';

const PREFIX = 'claw-sweep-test-';

describe('scratch directories', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'claw-scratch-spec-'));
    vi.stubEnv('TMPDIR', root);
    vi.stubEnv('TEMP', root);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });

  async function leave(name: string): Promise<string> {
    await mkdir(path.join(root, name));
    await writeFile(path.join(root, name, '0.pdf'), 'bytes of a user');
    return name;
  }

  function node(code: string): { pid: number; exited: Promise<unknown>; kill: () => void } {
    const child = spawn(process.execPath, ['-e', code], { stdio: 'ignore', windowsHide: true });
    return { pid: child.pid as number, exited: once(child, 'exit'), kill: () => child.kill() };
  }

  it('removes what an earlier life of this process left, files included', async () => {
    const directory = await createScratchDirectory(PREFIX);
    await writeFile(path.join(directory, '0.pdf'), 'bytes of a user');

    expect(await sweepScratchDirectories(PREFIX)).toBe(1);
    expect(await readdir(root)).toEqual([]);
  });

  it('removes those of a dead neighbour on this host and keeps those of a running one', async () => {
    const dead = node('0');
    await dead.exited;
    const alive = node('setInterval(() => {}, 1000)');
    try {
      await leave(`${PREFIX}${hostname()}-${String(dead.pid)}-aB3xYz`);
      const used = await leave(`${PREFIX}${hostname()}-${String(alive.pid)}-aB3xYz`);

      expect(await sweepScratchDirectories(PREFIX)).toBe(1);
      expect(await readdir(root)).toEqual([used]);
    } finally {
      alive.kill();
      await alive.exited;
    }
  });

  it('never touches another container, another prefix or a name it did not make', async () => {
    const names = [
      `${PREFIX}other-host-1-aB3xYz`,
      // A container whose name starts with this one's.
      `${PREFIX}${hostname()}-2-1-aB3xYz`,
      `claw-elsewhere-${hostname()}-1-aB3xYz`,
      `${PREFIX}${hostname()}-1`,
      `${PREFIX}aB3xYz`,
    ];
    await Promise.all(names.map((name) => leave(name)));

    expect(await sweepScratchDirectories(PREFIX)).toBe(0);
    expect((await readdir(root)).sort()).toEqual([...names].sort());
  });

  it('is no obstacle to a start when the temp folder cannot be read', async () => {
    vi.stubEnv('TMPDIR', path.join(root, 'missing'));
    vi.stubEnv('TEMP', path.join(root, 'missing'));
    await expect(sweepScratchDirectories(PREFIX)).resolves.toBe(0);
  });
});
