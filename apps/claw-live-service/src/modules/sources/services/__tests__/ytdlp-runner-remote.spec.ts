// yt-dlp in the `video-downloader` container: the real server and the real client over real
// sockets, with a Node script standing in for yt-dlp. The container-level proof (real yt-dlp, no
// secrets, no route out) is scripts/qa/egress-isolation-proof.mjs.
/* eslint-disable security/detect-non-literal-fs-filename -- temp files created by the spec itself */

import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startYtdlpRunnerServer } from '../../utilities/ytdlp-runner-server.utility';
import type { YtdlpRemoteTarget, YtdlpRunnerServer } from '../../types/ytdlp-runner.types';
import { runRemoteYtdlp } from '../../utilities/ytdlp-remote-client.utility';

const FAKE_TOOL = `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const after = (flag) => args[args.indexOf(flag) + 1];
const folder = args.includes('--paths') ? after('--paths') : null;
if (args.includes('sleep')) setTimeout(() => {}, 60000);
else {
  if (folder) {
    fs.writeFileSync(path.join(folder, 'media.mp4'), Buffer.alloc(3 * 1024 * 1024, 7));
    fs.writeFileSync(path.join(folder, 'media.f1.mp4.part'), 'half');
    if (args.includes('--load-info-json')) {
      fs.writeFileSync(path.join(folder, 'subs.vtt'), fs.readFileSync(after('--load-info-json')));
    }
    process.stdout.write(path.join(folder, 'media.mp4') + '\\n');
  } else process.stdout.write('facts\\n');
  process.stderr.write('WARNING: one\\nERROR: two\\n');
  process.exitCode = args.includes('fail') ? 1 : 0;
}
`;

describe('yt-dlp in the downloader container', () => {
  const limits = { timeoutMs: 20_000, maxOutputBytes: 64 * 1024 };
  let home: string;
  let server: YtdlpRunnerServer;
  let remote: YtdlpRemoteTarget;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), 'runner-spec-'));
    const tool = join(home, 'tool.cjs');
    await writeFile(tool, FAKE_TOOL);
    server = await startYtdlpRunnerServer({ host: '127.0.0.1', port: 0 }, [process.execPath, tool]);
    remote = { url: `http://127.0.0.1:${String(server.port)}`, proxyHost: 'unused' };
  });

  afterAll(async () => {
    await server.close();
    await rm(home, { recursive: true, force: true });
  });

  const folder = (): Promise<string> => mkdtemp(join(home, 'run-'));

  it('answers with the exit code, the output and the error lines', async () => {
    const lines: string[] = [];
    const result = await runRemoteYtdlp(remote, ['fail'], {
      ...limits,
      onStderrLine: (line) => lines.push(line),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toBe('facts\n');
    expect(result.stderrTail).toContain('ERROR: two');
    expect(lines).toEqual(['WARNING: one', 'ERROR: two']);
  });

  it('brings the finished files into the caller folder and names that folder in the output', async () => {
    const directory = await folder();

    const result = await runRemoteYtdlp(remote, ['--paths', directory], limits);

    expect(result.stdout.toString().trim()).toBe(join(directory, 'media.mp4'));
    expect(await readdir(directory)).toEqual(['media.mp4']);
    expect(await readFile(join(directory, 'media.mp4'))).toEqual(Buffer.alloc(3 * 1024 * 1024, 7));
  });

  it('sends the metadata file a run reads, and does not send it back', async () => {
    const directory = await folder();
    const info = join(directory, 'info.json');
    await writeFile(info, '{"id":"abc"}');

    await runRemoteYtdlp(remote, ['--paths', directory, '--load-info-json', info], limits);

    expect((await readdir(directory)).sort()).toEqual(['info.json', 'media.mp4', 'subs.vtt']);
    expect(await readFile(join(directory, 'subs.vtt'), 'utf8')).toBe('{"id":"abc"}');
  });

  it('reports a run that is over time with the local runner’s code', async () => {
    await expect(
      runRemoteYtdlp(remote, ['sleep'], { ...limits, timeoutMs: 500 }),
    ).rejects.toMatchObject({ code: 'PROCESS_TIMEOUT' });
  });

  it('stops when the caller aborts', async () => {
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 200);

    await expect(
      runRemoteYtdlp(remote, ['sleep'], { ...limits, signal: abort.signal }),
    ).rejects.toMatchObject({ code: 'PROCESS_ABORTED' });
  });

  it('runs nothing when the downloader cannot be reached', async () => {
    await expect(
      runRemoteYtdlp({ url: 'http://127.0.0.1:1', proxyHost: 'unused' }, ['x'], limits),
    ).rejects.toMatchObject({ code: 'PROCESS_SPAWN_FAILED' });
  });

  it('refuses a request that is not a run', async () => {
    const response = await fetch(`${remote.url}/run`, { method: 'POST', body: '{"args":"rm"}' });

    expect(response.status).toBe(400);
  });
});

describe('a downloader that has been taken over', () => {
  let liar: Server;
  let reply = '';

  beforeAll(async () => {
    liar = createServer((incoming, response) => {
      incoming.resume();
      incoming.on('end', () => response.end(reply));
    });
    await new Promise<void>((done) => liar.listen(0, '127.0.0.1', done));
  });

  afterAll(() => {
    liar.close();
  });

  const answer = (file: { name: string; size: number }): string =>
    `${JSON.stringify({ errorCode: null, exitCode: 0, stdout: '', stderrTail: '', stderrLines: [], files: [file] })}\nowned`;

  const ask = (directory: string, args: string[] = ['--paths', directory]): Promise<unknown> =>
    runRemoteYtdlp(
      { url: `http://127.0.0.1:${String((liar.address() as AddressInfo).port)}`, proxyHost: 'x' },
      args,
      { timeoutMs: 5000, maxOutputBytes: 1024 },
    );

  it.each(['../escaped', '..', 'a/b', 'a\\b'])(
    'cannot write outside the folder (%s)',
    async (name) => {
      const home = await mkdtemp(join(tmpdir(), 'liar-spec-'));
      const directory = await mkdtemp(join(home, 'run-'));
      reply = answer({ name, size: 5 });

      await expect(ask(directory)).rejects.toMatchObject({ code: 'PROCESS_SPAWN_FAILED' });
      expect(existsSync(join(home, 'escaped'))).toBe(false);
      expect(await readdir(directory)).toEqual([]);
      await rm(home, { recursive: true, force: true });
    },
  );

  it('cannot hand a file to a run that asked for none', async () => {
    reply = answer({ name: 'surprise', size: 5 });

    await expect(ask('', ['--version'])).rejects.toMatchObject({
      code: 'PROCESS_OUTPUT_TOO_LARGE',
    });
  });

  it('cannot answer with more output than the caller allows', async () => {
    reply = `${'x'.repeat(5 * 1024 * 1024)}\n`;

    await expect(ask('', ['--version'])).rejects.toMatchObject({
      code: expect.stringMatching(/^PROCESS_/u),
    });
  });
});
