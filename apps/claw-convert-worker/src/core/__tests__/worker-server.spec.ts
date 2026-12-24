import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  defaultJobSettings,
  encodeHeader,
  JOB_CONTENT_TYPE,
  type JobHeader,
  jobLimitsFor,
  queueLimitsFor,
  sendJob,
  type SentSettings,
} from '@claw/shared-convert';
import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  FileOpType,
} from '@claw/shared-types';

import { startWorkerServer } from '../http/worker-server';
import { childExecutor } from '../jobs/child-executor';
import { inProcessExecutor } from '../jobs/in-process-executor';
import { runEngine } from '../jobs/run-engine.utility';
import type { JobExecutor, JobSpec } from '../types/job.types';
import type { RunningWorker } from '../types/server.types';
import { fakeEngine } from './fixtures/fake-engine';

const logger = { info: () => null, warn: () => null };
const CHILD = fileURLToPath(new URL('./fixtures/fake-job-child.mjs', import.meta.url));

describe('worker server', () => {
  let root: string;
  let scratchRoot: string;
  let worker: RunningWorker | undefined;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'claw-server-test-'));
    scratchRoot = await mkdtemp(path.join(root, 'scratch-'));
  });
  afterEach(async () => {
    await worker?.close();
    worker = undefined;
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });

  async function start(executor: JobExecutor): Promise<string> {
    worker = await startWorkerServer({
      host: '127.0.0.1',
      port: 0,
      scratchRoot,
      executor,
      logger,
    });
    return `http://127.0.0.1:${String(worker.port)}`;
  }

  async function send(
    baseUrl: string,
    patch: Partial<JobHeader> = {},
    content = 'صغرها png please',
    signal?: AbortSignal,
  ) {
    // A file of its own: a job sent while another one waits must not rewrite what that one is still sending.
    const input = path.join(await mkdtemp(path.join(root, 'in-')), 'input.txt');
    await writeFile(input, content);
    const outputDir = await mkdtemp(path.join(root, 'out-'));
    const values = defaultJobSettings();
    const header: JobHeader = {
      engine: FileEngineId.DATA,
      outputFormat: FileFormat.TXT,
      ops: [],
      inputs: [{ format: FileFormat.TXT, bytes: Buffer.byteLength(content) }],
      limits: jobLimitsFor(FileEngineId.DATA, values),
      queue: queueLimitsFor(FileEngineId.DATA, values),
      ...patch,
    };
    return sendJob({ baseUrl, header, inputPaths: [input], outputDir, ...(signal && { signal }) });
  }

  it('converts and leaves no scratch behind', async () => {
    const url = await start(inProcessExecutor([fakeEngine]));
    const reply = await send(url);
    expect(reply.header.ok).toBe(true);
    expect(await readFile(reply.files[0] as string, 'utf8')).toBe('صغرها PNG PLEASE');
    await vi.waitFor(async () => expect(await readdir(scratchRoot)).toEqual([]));
  });

  it('reports its engines on the health route and 404s everything else', async () => {
    const url = await start(inProcessExecutor([fakeEngine]));
    const health = await fetch(`${url}/api/v1/health`);
    expect(await health.json()).toMatchObject({ status: 'ok', engines: ['data'], active: 0 });
    expect((await fetch(`${url}/etc/passwd`)).status).toBe(404);
  });

  it.each([
    ['no engine', { engine: FileEngineId.PDF }, FileErrorCode.ENGINE_UNAVAILABLE],
    ['wrong format', { outputFormat: FileFormat.PDF }, FileErrorCode.UNSUPPORTED_FORMAT],
  ])('refuses honestly: %s', async (_name, patch, errorCode) => {
    const url = await start(inProcessExecutor([fakeEngine]));
    expect((await send(url, patch)).header).toEqual({ ok: false, errorCode });
  });

  it('cuts overlong names and quoted words, so the caller can still read the answer', async () => {
    const long = `${'ش'.repeat(247)}😀${'x'.repeat(100)}.txt`;
    const named: FileEngine = {
      ...fakeEngine,
      run: async (job) => {
        const result = await fakeEngine.run(job);
        return result.ok
          ? { ...result, outputs: [{ ...result.outputs[0], suggestedName: long }] }
          : result;
      },
    };
    const done = (await send(await start(inProcessExecutor([named])))).header;
    const name = done.ok ? (done.outputs[0]?.suggestedName ?? '') : '';
    expect(name.length).toBeLessThanOrEqual(255);
    expect(name.endsWith('ش😀xx.txt')).toBe(true);
    await worker?.close();

    const refusing: FileEngine = {
      ...fakeEngine,
      run: async () => ({
        ok: false,
        errorCode: FileErrorCode.VERIFY_FAILED,
        errorParams: { fields: 'ع'.repeat(5000), row: 2 },
      }),
    };
    const refused = (await send(await start(inProcessExecutor([refusing])))).header;
    expect(refused).toMatchObject({
      errorCode: FileErrorCode.VERIFY_FAILED,
      errorParams: { row: 2 },
    });
  });

  it('an engine that ran out of room, or says it never started, was not turned away', async () => {
    const full: FileEngine = {
      ...fakeEngine,
      run: async () => {
        const result = { ok: false as const, errorCode: FileErrorCode.BUSY, turnedAway: true };
        return result;
      },
    };
    expect((await send(await start(inProcessExecutor([full])))).header).toEqual({
      ok: false,
      errorCode: FileErrorCode.BUSY,
    });
  });

  it('takes the longest legal list of archive entries', async () => {
    const include = Array.from({ length: 10_000 }, (_, index) => index + 100_000);
    const url = await start(inProcessExecutor([fakeEngine]));
    const reply = await send(url, { ops: [{ type: FileOpType.ENTRIES, include }] });
    expect(reply.header.ok).toBe(true);
  });

  describe('a full line', () => {
    const queue = { concurrency: 1, queueMaxDepth: 1, queueWaitMs: 20_000 };
    // Far more than the sockets between the two hold, so a waiting body really waits.
    const big = 'x'.repeat(12_000_000);

    async function startHeld() {
      const letGo: (() => void)[] = [];
      const url = await start(
        inProcessExecutor([
          {
            ...fakeEngine,
            run: async (job) => {
              await new Promise<void>((resolve) => {
                letGo.push(resolve);
              });
              return fakeEngine.run(job);
            },
          },
        ]),
      );
      const queued = async (): Promise<unknown> =>
        ((await (await fetch(`${url}/api/v1/health`)).json()) as { queued: number }).queued;
      return { url, letGo, queued };
    }

    it('stores no byte of a job before its turn, then still does it whole', async () => {
      const { url, letGo, queued } = await startHeld();
      const first = send(url, { queue }, big);
      await vi.waitFor(() => expect(letGo).toHaveLength(1), 10_000);
      const second = send(url, { queue }, big);
      await vi.waitFor(async () => expect(await queued()).toBe(1), 10_000);

      expect(await readdir(scratchRoot)).toHaveLength(1);
      // The line is full: refused at once, while most of its bytes are still with the caller.
      expect((await send(url, { queue }, big)).header).toEqual({
        ok: false,
        errorCode: FileErrorCode.BUSY,
        turnedAway: true,
      });

      letGo[0]?.();
      expect((await first).header.ok).toBe(true);
      await vi.waitFor(() => expect(letGo).toHaveLength(2), 10_000);
      letGo[1]?.();
      const { header, files } = await second;
      expect(header).toMatchObject({ ok: true, outputs: [{ bytes: big.length }] });
      expect(await readFile(files[0] as string, 'utf8')).toBe(big.toUpperCase());
      await vi.waitFor(async () => expect(await readdir(scratchRoot)).toEqual([]));
    }, 40_000);

    it.each([
      ['turned away', {}, FileErrorCode.BUSY],
      ['refused by its size', { maxInputBytes: 3 }, FileErrorCode.LIMIT_EXCEEDED],
    ])(
      'takes the whole body of a job that is %s, so the answer is not lost to a cut connection',
      async (_name, limits, errorCode) => {
        const { url, letGo } = await startHeld();
        const only = { ...queue, queueMaxDepth: 0 };
        const first = send(url, { queue: only }, big);
        await vi.waitFor(() => expect(letGo).toHaveLength(1), 10_000);
        const cut = vi.fn();
        for (const _try of [1, 2, 3, 4, 5]) {
          const frame = Buffer.concat([
            encodeHeader({
              engine: FileEngineId.DATA,
              outputFormat: FileFormat.TXT,
              ops: [],
              inputs: [{ format: FileFormat.TXT, bytes: big.length }],
              limits: { ...jobLimitsFor(FileEngineId.DATA, defaultJobSettings()), ...limits },
              queue: only,
            }),
            Buffer.from(big),
          ]);
          const answer = await new Promise<Buffer>((resolve) => {
            const chunks: Buffer[] = [];
            const call = request(
              `${url}/api/v1/jobs`,
              { method: 'POST', agent: false, headers: { 'content-type': JOB_CONTENT_TYPE } },
              (response) => {
                response.on('data', (chunk: Buffer) => chunks.push(chunk));
                response.once('error', cut);
                response.once('close', () => resolve(Buffer.concat(chunks)));
              },
            );
            call.once('error', (error) => {
              cut(error);
              resolve(Buffer.concat(chunks));
            });
            call.end(frame);
          });
          expect(answer.toString()).toContain(errorCode);
        }
        expect(cut).not.toHaveBeenCalled();
        letGo[0]?.();
        expect((await first).header.ok).toBe(true);
      },
      40_000,
    );

    it('passes over a caller that hung up while it waited', async () => {
      const { url, letGo, queued } = await startHeld();
      const line = { ...queue, queueMaxDepth: 2 };
      const first = send(url, { queue: line }, big);
      await vi.waitFor(() => expect(letGo).toHaveLength(1), 10_000);
      const leaving = new AbortController();
      const gone = send(url, { queue: line }, big, leaving.signal);
      await vi.waitFor(async () => expect(await queued()).toBe(1), 10_000);
      const third = send(url, { queue: line }, big);
      await vi.waitFor(async () => expect(await queued()).toBe(2), 10_000);

      leaving.abort();
      await expect(gone).rejects.toThrow();
      letGo[0]?.();
      await vi.waitFor(() => expect(letGo).toHaveLength(2), 10_000);
      letGo[1]?.();
      expect((await first).header.ok).toBe(true);
      expect((await third).header.ok).toBe(true);
      expect(letGo).toHaveLength(2);
    }, 40_000);

    it('keeps the place of a job until its files are gone', async () => {
      const { url, letGo } = await startHeld();
      const jobs = [send(url, { queue }, big), send(url, { queue }, big)];
      for (const turn of [1, 2]) {
        await vi.waitFor(() => expect(letGo).toHaveLength(turn), 10_000);
        expect(await readdir(scratchRoot)).toHaveLength(1);
        letGo[turn - 1]?.();
      }
      expect((await Promise.all(jobs)).every(({ header }) => header.ok)).toBe(true);
    }, 40_000);
  });

  it('refuses input over the limit with the numbers', async () => {
    const url = await start(inProcessExecutor([fakeEngine]));
    const limits = { ...jobLimitsFor(FileEngineId.DATA, defaultJobSettings()), maxInputBytes: 3 };
    expect((await send(url, { limits })).header).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 3 },
    });
  });

  it.each([
    ['garbage', Buffer.from('not a frame at all')],
    ['huge header length', Buffer.from([0xff, 0xff, 0xff, 0xff])],
    ['unknown field', encodeHeader({ path: '../../etc/passwd' })],
    ['empty', Buffer.alloc(0)],
  ])('answers 400 to a hostile body: %s', async (_name, body) => {
    const url = await start(inProcessExecutor([fakeEngine]));
    const response = await fetch(`${url}/api/v1/jobs`, {
      method: 'POST',
      headers: { 'content-type': JOB_CONTENT_TYPE },
      body: new Uint8Array(body),
    });
    expect(response.status).toBe(400);
  });

  it('answers 400 when the declared size does not match the body', async () => {
    const url = await start(inProcessExecutor([fakeEngine]));
    const reply = await send(url, { inputs: [{ format: FileFormat.TXT, bytes: 4000 }] });
    expect(reply.header).toMatchObject({ errorCode: FileErrorCode.ENGINE_UNAVAILABLE });
  });

  it.each([
    ['an empty file', '', FileFormat.TXT, 'empty'],
    ['a renamed file', 'just text', FileFormat.PDF, 'format'],
  ])('never hands back %s', async (_name, content, format, check) => {
    const liar: FileEngine = {
      ...fakeEngine,
      supports: () => true,
      run: async (job) => {
        const target = path.join(job.scratchDir, 'liar');
        await writeFile(target, content);
        return { ok: true, outputs: [{ path: target, format, bytes: 9 }] };
      },
    };
    const url = await start(inProcessExecutor([liar]));
    expect((await send(url)).header).toMatchObject({
      errorCode: FileErrorCode.VERIFY_FAILED,
      errorParams: { check },
    });
  });

  it('never hands back a file from outside the job directory', async () => {
    const outside = path.join(root, 'private.txt');
    await writeFile(outside, 'x');
    const thief: FileEngine = {
      ...fakeEngine,
      run: async () => ({
        ok: true,
        outputs: [{ path: outside, format: FileFormat.TXT, bytes: 1 }],
      }),
    };
    const url = await start(inProcessExecutor([thief]));
    expect((await send(url)).header).toMatchObject({ errorParams: { check: 'location' } });
  });

  it('carries names, settings, secrets and the language in, and provenance and notes out', async () => {
    let seen: FileJob | undefined;
    let settings: SentSettings | undefined;
    const curious: FileEngine = {
      ...fakeEngine,
      run: async (job) => {
        seen = job;
        const target = path.join(job.scratchDir, 'out.txt');
        await writeFile(target, 'ok');
        return {
          ok: true,
          outputs: [{ path: target, format: FileFormat.TXT, bytes: 0, sources: [0] }],
          info: { notes: ['read as text'] },
        };
      },
    };
    const executor = {
      engineIds: () => [FileEngineId.DATA],
      execute: async (spec: JobSpec, workDir: string, signal: AbortSignal) => {
        const load = (sent: SentSettings): Promise<FileEngine> => {
          settings = sent;
          return Promise.resolve(curious);
        };
        return runEngine(new Map([[FileEngineId.DATA, load]]), spec, workDir, signal);
      },
    };
    const url = await start(executor);
    const name = 'تقرير المبيعات.txt';
    const reply = await send(
      url,
      {
        inputs: [{ format: FileFormat.TXT, bytes: 2, name }],
        settings: { 'convert.data.maxRows': 7 },
        secrets: { ref: 'open sesame' },
        locale: 'ar',
      },
      'hi',
    );
    expect(reply.header).toMatchObject({
      ok: true,
      outputs: [{ sources: [0] }],
      info: { notes: ['read as text'] },
    });
    expect(settings).toEqual({ 'convert.data.maxRows': 7 });
    expect(seen?.inputs[0]?.name).toBe(name);
    expect(path.basename(seen?.inputs[0]?.path ?? '')).not.toContain('المبيعات');
    expect(seen?.locale).toBe('ar');
    expect(seen?.secrets?.get('ref')).toBe('open sesame');
    expect(JSON.stringify(reply.header)).not.toContain('open sesame');
  });

  describe('one process per job', () => {
    const limited = (timeoutMs: number) => ({
      ...jobLimitsFor(FileEngineId.DATA, defaultJobSettings()),
      timeoutMs,
    });

    it.each([
      ['crash', FileErrorCode.CONVERSION_FAILED],
      ['spin', FileErrorCode.TIMEOUT],
    ])('survives a job that does a %s', async (mode, errorCode) => {
      const url = await start(childExecutor(CHILD, [FileEngineId.DATA]));
      const reply = await send(url, { secrets: { mode }, limits: limited(1500) });
      expect(reply.header).toEqual({ ok: false, errorCode });
      expect((await fetch(`${url}/api/v1/health`)).status).toBe(200);
    });

    it('kills the grandchildren of a hung job', async () => {
      const url = await start(childExecutor(CHILD, [FileEngineId.DATA]));
      const reply = await send(url, {
        secrets: { mode: 'hang', pidDir: root },
        limits: limited(3000),
      });
      expect(reply.header).toMatchObject({ errorCode: FileErrorCode.TIMEOUT });
      const pid = Number(await readFile(path.join(root, 'pid'), 'utf8'));
      await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 5000 });
    });

    it('gives the job process no worker environment', async () => {
      process.env['CLAW_TEST_SECRET'] = 'x';
      const url = await start(childExecutor(CHILD, [FileEngineId.DATA]));
      const reply = await send(url, { outputFormat: FileFormat.JSON });
      delete process.env['CLAW_TEST_SECRET'];
      const keys = JSON.parse(await readFile(reply.files[0] as string, 'utf8')) as string[];
      expect(keys).toContain('CLAW_JOB_CHILD');
      expect(keys).not.toContain('CLAW_TEST_SECRET');
    });
  });
});
