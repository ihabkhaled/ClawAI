// The whole broker over its real route: real controller, token guard, managers, FilesService, security
// pipeline and ClamAV client (against a clamd on a socket), real job protocol (against a worker over
// HTTP). Only the database, Redis, auth-service and the engines themselves are made up.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FileErrorCode, FileFormat, FileOrigin } from '@claw/shared-types';
import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type FakeClamd, startFakeClamd } from './support/fake-clamd.helper';
import { type FakeWorker, startFakeWorker, type WorkerAnswer } from './support/fake-worker.helper';
import { TransformSlotsManager } from '../managers/transform-slots.manager';
import { createTransformApp, type TransformApp } from './support/transform-app.helper';

const TOKEN = 'a-test-inter-service-token-that-is-long-enough';
const state = vi.hoisted(() => ({ clamPort: 0, storagePath: '', workerUrl: '' }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CLAMAV_ENABLED: true,
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: state.clamPort,
      INTER_SERVICE_AUTH_TOKEN: 'a-test-inter-service-token-that-is-long-enough',
      FILE_RETENTION_DAYS: 0,
      FILE_STORAGE_PATH: state.storagePath,
      CONVERT_WORKER_URL: state.workerUrl,
    }),
  },
}));
// A restarted clamd takes 90 s; the test must not.
vi.mock('../../../common/constants/clamav.constants', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  CLAMAV_SCAN_DEADLINE_MS: 100,
  CLAMAV_RETRY_BASE_DELAY_MS: 5,
  CLAMAV_RETRY_MAX_DELAY_MS: 10,
  CLAMAV_FAIL_FAST_WINDOW_MS: 1,
}));

const CSV = 'city,people\nCairo,10\nBerlin,4\n';
const JSON_TEXT = '[{"city":"Cairo","people":10},{"city":"Berlin","people":4}]';

const json = (text = JSON_TEXT): { format: FileFormat; bytes: number } => ({
  format: FileFormat.JSON,
  bytes: Buffer.byteLength(text),
});
const oneJson: WorkerAnswer = {
  header: { ok: true, outputs: [json()] },
  files: [Buffer.from(JSON_TEXT)],
};

let root = '';
let temporary = '';
let clamd: FakeClamd;
let worker: FakeWorker;
let target: TransformApp;
let logged: string[] = [];
const environment = {
  TEMP: process.env['TEMP'],
  TMP: process.env['TMP'],
  TMPDIR: process.env['TMPDIR'],
};

const request = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  userId: 'user-1',
  reservation: { userMessageId: 'message-1', operationIndex: 0, regenerateCounter: 0 },
  action: 'convert',
  sources: [{ fileId: 'source' }],
  outputFormats: ['json'],
  ...patch,
});
const keepLog = (message: unknown): void => {
  logged.push(String(message));
};
const stored = (): string[] => [...target.rows.keys()].filter((id) => id.startsWith('file-'));
const onDisk = (id: string): string => readFileSync(target.rows.get(id)?.storagePath ?? '', 'utf8');
const first = async (patch: Record<string, unknown> = {}) =>
  (await target.call(request(patch))).body.results[0];

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'claw-transform-route-'));
  state.storagePath = join(root, 'storage');
  temporary = join(root, 'tmp');
  mkdirSync(temporary);
  // What the feature leaves behind in its own staging folder is part of the test.
  process.env['TEMP'] = temporary;
  process.env['TMP'] = temporary;
  process.env['TMPDIR'] = temporary;
  clamd = await startFakeClamd();
});

afterAll(async () => {
  Object.assign(process.env, environment);
  await clamd.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

beforeEach(async () => {
  logged = [];
  for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(keepLog);
  }
  rmSync(state.storagePath, { recursive: true, force: true });
  clamd.scans = 0;
  clamd.foundIn = null;
  clamd.isCrashing = false;
  state.clamPort = clamd.port;
  worker = await startFakeWorker();
  worker.answer = () => oneJson;
  state.workerUrl = worker.url;
  target = await createTransformApp(TOKEN);
  target.put({ id: 'source', filename: 'cities.csv', bytes: CSV });
});

afterEach(async () => {
  await target.app.close();
  await worker.close();
  vi.restoreAllMocks();
  // Whatever happened, no copy of a user's file stays in the staging folder.
  expect(readdirSync(temporary)).toEqual([]);
});

describe('a crash in the middle of a job', () => {
  it('leaves staging folders that the next start removes, and only those', async () => {
    let staged: string[] = [];
    worker.answer = () => {
      staged = readdirSync(temporary);
      return oneJson;
    };
    await first();
    // The sources and the outputs. Put back, as a killed process would have left them.
    expect(staged).toHaveLength(2);
    const elsewhere = 'claw-transform-another-replica-1-aB3xYz';
    for (const name of [...staged, elsewhere]) {
      mkdirSync(join(temporary, name));
      writeFileSync(join(temporary, name, '0.csv'), CSV);
    }

    await target.app.close();
    target = await createTransformApp(TOKEN);

    expect(readdirSync(temporary)).toEqual([elsewhere]);
    rmSync(join(temporary, elsewhere), { recursive: true });
  });
});

describe('a conversion', () => {
  it('scans the source, sends it, then scans, verifies and keeps the output, and counts one slot', async () => {
    const result = await first();

    expect(result).toEqual({
      ok: true,
      format: 'json',
      outputs: [
        {
          fileId: 'file-2',
          filename: 'cities.json',
          mimeType: 'application/json',
          sizeBytes: JSON_TEXT.length,
          format: 'json',
        },
      ],
      lossNotes: [],
      missed: [],
    });
    expect(onDisk('file-2')).toBe(JSON_TEXT);
    expect(target.rows.get('file-2')).toMatchObject({ userId: 'user-1' });
    expect(target.rows.get('file-2')).not.toHaveProperty('provenance');
    expect(clamd.scans).toBe(2);
    expect(worker.calls).toHaveLength(1);
    expect(worker.calls[0]?.inputs[0]?.toString()).toBe(CSV);
    expect(worker.calls[0]?.header).toMatchObject({ engine: 'data', outputFormat: 'json' });
    expect([...target.auth.holds]).toEqual([['file:message-1:0:0', 'CONSUMED']]);
  });

  it('makes each asked format as its own job and slot, and reads the source once', async () => {
    worker.answer = ({ header }) => {
      const text =
        header.outputFormat === FileFormat.JSON ? JSON_TEXT : 'city\tpeople\nCairo\t10\n';
      return {
        header: { ok: true, outputs: [{ format: header.outputFormat, bytes: text.length }] },
        files: [Buffer.from(text)],
      };
    };

    const { body } = await target.call(
      request({
        outputFormats: ['json', 'tsv', 'json'],
        reservation: { userMessageId: 'm', operationIndex: 3, regenerateCounter: 1 },
      }),
    );

    expect(body.results.map(({ ok, format }) => [ok, format])).toEqual([
      [true, 'json'],
      [true, 'tsv'],
    ]);
    expect([...target.auth.holds.keys()]).toEqual(['file:m:3:1', 'file:m:4:1']);
    expect(clamd.scans).toBe(3);
  });

  it('one format that fails does not take the other with it', async () => {
    worker.answer = ({ header }) =>
      header.outputFormat === FileFormat.JSON
        ? oneJson
        : { header: { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED } };

    const { body } = await target.call(request({ outputFormats: ['tsv', 'json'] }));

    expect(body.results.map(({ ok }) => ok)).toEqual([false, true]);
    expect([...target.auth.holds.values()]).toEqual(['RELEASED', 'CONSUMED']);
  });

  it('takes pasted text as an input', async () => {
    const result = await first({
      sources: [],
      texts: [{ format: 'csv', content: CSV }],
      outputName: 'people',
    });

    expect(result).toMatchObject({ ok: true, outputs: [{ filename: 'people.json' }] });
    expect(worker.calls[0]?.inputs[0]?.toString()).toBe(CSV);
    expect(clamd.scans).toBe(2);
  });

  it('keeps an output byte for byte: an asked-for TIFF is not turned into something else', async () => {
    const image = sharp({ create: { width: 4, height: 3, channels: 3, background: 'red' } });
    const tiff = await image.clone().tiff().toBuffer();
    target.put({
      id: 'source',
      filename: 'photo.png',
      mimeType: 'image/png',
      bytes: await image.clone().png().toBuffer(),
    });
    worker.answer = () => ({
      header: { ok: true, outputs: [{ format: FileFormat.TIFF, bytes: tiff.length }] },
      files: [tiff],
    });

    const result = await first({ outputFormats: ['tiff'] });

    expect(result).toMatchObject({ ok: true, outputs: [{ mimeType: 'image/tiff' }] });
    expect(readFileSync(target.rows.get('file-2')?.storagePath ?? '').equals(tiff)).toBe(true);
  });

  it('passes on what the conversion dropped', async () => {
    worker.answer = () => ({
      header: {
        ok: true,
        outputs: [json()],
        lossNotes: ['formatting'],
        info: { notes: ['rows_cut'] },
      } as never,
      files: [Buffer.from(JSON_TEXT)],
    });

    const result = await first();

    expect(result).toMatchObject({ info: { notes: ['rows_cut'] } });
  });
});

describe('whose file, and which file', () => {
  it("answers another user's file exactly like one that does not exist", async () => {
    target.put({ id: 'foreign', userId: 'user-2', filename: 'secret.csv', bytes: CSV });

    const foreign = await target.call(request({ sources: [{ fileId: 'foreign' }] }));
    const unknown = await target.call(request({ sources: [{ fileId: 'nothing' }] }));

    expect(foreign.body).toEqual({
      results: [{ ok: false, format: 'json', errorCode: 'SOURCE_MISSING' }],
    });
    expect(foreign.body).toEqual(unknown.body);
    expect(clamd.scans).toBe(0);
    expect(worker.calls).toEqual([]);
    expect(target.auth.reserved).toEqual([]);
  });

  it('one foreign file among the user’s own refuses the whole request', async () => {
    target.put({ id: 'foreign', userId: 'user-2', filename: 'secret.csv', bytes: CSV });

    const result = await first({ sources: [{ fileId: 'source' }, { fileId: 'foreign' }] });

    expect(result).toMatchObject({ errorCode: 'SOURCE_MISSING' });
    expect(clamd.scans).toBe(0);
  });

  it('refuses a file past its retention, one whose bytes are gone, and an empty one', async () => {
    target.put({ id: 'old', filename: 'a.csv', bytes: CSV, retentionExpiresAt: new Date(1) });
    target.put({
      id: 'gone',
      filename: 'a.csv',
      bytes: CSV,
      storagePath: join(state.storagePath, 'never-written.csv'),
    });
    target.put({ id: 'empty', filename: 'a.csv', bytes: '' });
    const codes: unknown[] = [];
    for (const fileId of ['old', 'gone', 'empty']) {
      const result = await first({ sources: [{ fileId }] });
      codes.push(result?.ok === false && result.errorCode);
    }

    expect(codes).toEqual(['EXPIRED', 'SOURCE_MISSING', 'SOURCE_CORRUPT']);
  });

  it('judges a file by its bytes, not by its name', async () => {
    target.put({
      id: 'source',
      filename: 'table.csv',
      bytes: await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } })
        .png()
        .toBuffer(),
    });

    expect(await first()).toMatchObject({ ok: false });
    expect(worker.calls).toEqual([]);
  });
});

describe('where a file came from', () => {
  const platform = { origin: FileOrigin.PLATFORM, platform: 'youtube' };

  it('the new file carries the strictest origin of its sources', async () => {
    target.put({ id: 'link', filename: 'b.csv', bytes: CSV, provenance: { origin: 'link' } });
    target.put({ id: 'media', filename: 'c.csv', bytes: CSV, provenance: platform });

    await first({ sources: [{ fileId: 'source' }, { fileId: 'link' }, { fileId: 'media' }] });
    const [id = ''] = stored();

    expect(target.rows.get(id)?.provenance).toEqual(platform);
  });

  it('each output of a batch carries only the origin of the files it was made from', async () => {
    target.put({ id: 'media', filename: 'c.csv', bytes: CSV, provenance: platform });
    const outputs = [[0], [1], [7]].map((sources) => ({ ...json(), sources }));
    worker.answer = () => ({
      header: { ok: true, outputs },
      files: outputs.map(() => Buffer.from(JSON_TEXT)),
    });

    await first({ sources: [{ fileId: 'source' }, { fileId: 'media' }] });

    expect(stored().map((id) => target.rows.get(id)?.provenance ?? null)).toEqual([
      null,
      platform,
      // An index the request does not have proves nothing, so every source counts.
      platform,
    ]);
  });

  it('an administrator can close platform media, and only that', async () => {
    target.put({ id: 'media', filename: 'c.csv', bytes: CSV, provenance: platform });
    await target.set({ 'file.transform.platformSourcesEnabled': 'false' });

    expect(await first({ sources: [{ fileId: 'media' }] })).toEqual({
      ok: false,
      format: 'json',
      errorCode: 'PROTECTED_CONTENT',
    });
    expect(await first()).toMatchObject({ ok: true });
  });

  it('a mark that cannot be read counts as the strictest one', async () => {
    target.put({ id: 'odd', filename: 'c.csv', bytes: CSV, provenance: { origin: 'moon' } });
    await target.set({ 'file.transform.platformSourcesEnabled': 'false' });

    expect(await first({ sources: [{ fileId: 'odd' }] })).toMatchObject({
      errorCode: 'PROTECTED_CONTENT',
    });
  });
});

describe('scanning (rule 73)', () => {
  it('an infected source never reaches the worker and takes no slot', async () => {
    clamd.foundIn = 'Cairo,10';

    expect(await first()).toMatchObject({ ok: false, errorCode: 'SCAN_REFUSED' });
    expect(worker.calls).toEqual([]);
    expect(target.auth.reserved).toEqual([]);
  });

  it('an infected pasted text never reaches the worker', async () => {
    clamd.foundIn = 'Cairo,10';

    const result = await first({ sources: [], texts: [{ format: 'csv', content: CSV }] });

    expect(result).toMatchObject({ errorCode: 'SCAN_REFUSED' });
    expect(worker.calls).toEqual([]);
  });

  it('an infected output is not kept and gives the slot back', async () => {
    clamd.foundIn = '"people":10';

    expect(await first()).toMatchObject({ ok: false, errorCode: 'SCAN_REFUSED' });
    expect(worker.calls).toHaveLength(1);
    expect(stored()).toEqual([]);
    expect([...target.auth.holds.values()]).toEqual(['RELEASED']);
    expect(target.published).toEqual([]);
  });

  it('refuses when the scanner is down, before and after the job', async () => {
    state.clamPort = 1;
    expect(await first()).toMatchObject({ errorCode: 'SCANNER_UNAVAILABLE' });
    expect(worker.calls).toEqual([]);

    state.clamPort = clamd.port;
    worker.answer = () => {
      state.clamPort = 1;
      return oneJson;
    };
    expect(await first()).toEqual({ ok: false, format: 'json', errorCode: 'SCANNER_UNAVAILABLE' });
    expect(stored()).toEqual([]);
    expect([...target.auth.holds.values()]).toEqual(['RELEASED']);
    // Our outage, not a failed file of the user.
    expect(target.auth.reasons).toEqual(['BUSY']);
  });

  it('a file the scanner dies on is refused and is a failed file', async () => {
    worker.answer = () => {
      clamd.isCrashing = true;
      return oneJson;
    };

    expect(await first()).toMatchObject({ ok: false, errorCode: 'SCANNER_UNAVAILABLE' });
    expect(stored()).toEqual([]);
    expect(target.auth.reasons).toEqual([undefined]);
  });
});

describe('an output that must not be handed over', () => {
  it.each([
    ['not JSON at all', '{"city": '],
    ['empty JSON', '   '],
  ])('%s is refused, not kept and not counted', async (_label, text) => {
    worker.answer = () => ({
      header: { ok: true, outputs: [json(text)] },
      files: [Buffer.from(text)],
    });

    expect(await first()).toMatchObject({ ok: false, errorCode: 'VERIFY_FAILED' });
    expect(stored()).toEqual([]);
    expect([...target.auth.holds.values()]).toEqual(['RELEASED']);
  });

  it('a batch says what is missing and counts once for what was kept', async () => {
    const bad = '{"broken"';
    worker.answer = () => ({
      header: {
        ok: true,
        outputs: [json(), { ...json(bad), suggestedName: 'second.json' }],
        missed: [{ inputIndex: 0, errorCode: FileErrorCode.SOURCE_CORRUPT }],
      },
      files: [Buffer.from(JSON_TEXT), Buffer.from(bad)],
    });

    const result = await first();

    expect(result).toMatchObject({
      ok: true,
      outputs: [{ filename: 'cities.json' }],
      missed: [
        { name: 'cities.csv', errorCode: 'SOURCE_CORRUPT' },
        { name: 'second.json', errorCode: 'VERIFY_FAILED' },
      ],
    });
    expect(stored()).toHaveLength(1);
    expect([...target.auth.holds.values()]).toEqual(['CONSUMED']);
  });

  it('a scanner that dies in the middle of a batch takes back what was kept', async () => {
    const [okText, lateText] = [JSON_TEXT, '[{"late":true}]'];
    worker.answer = () => ({
      header: { ok: true, outputs: [json(okText), json(lateText)] },
      files: [Buffer.from(okText), Buffer.from(lateText)],
    });
    const create = target.rows.set.bind(target.rows);
    target.rows.set = (id, row) => {
      state.clamPort = 1;
      return create(id, row);
    };

    expect(await first()).toMatchObject({ ok: false, errorCode: 'SCANNER_UNAVAILABLE' });
    expect(stored()).toEqual([]);
    expect(readdirSync(state.storagePath).filter((name) => name.endsWith('.json'))).toEqual([]);
  });
});

describe('a worker that cannot help', () => {
  it('its own refusal is passed on, and the slot comes back', async () => {
    worker.answer = () => ({
      header: { ok: false, errorCode: FileErrorCode.PASSWORD_REQUIRED },
    });

    expect(await first()).toEqual({ ok: false, format: 'json', errorCode: 'PASSWORD_REQUIRED' });
    expect([...target.auth.holds.values()]).toEqual(['RELEASED']);
  });

  it('no free place in the worker is not a failed file of the user', async () => {
    worker.answer = () => ({
      header: { ok: false, errorCode: FileErrorCode.BUSY, turnedAway: true },
    });

    expect(await first()).toEqual({ ok: false, format: 'json', errorCode: 'BUSY' });
    expect([...target.auth.holds.values()]).toEqual(['RELEASED']);
    expect(target.auth.reasons).toEqual(['BUSY']);
  });

  it.each([
    ['ran out of room while it worked on the file', FileErrorCode.BUSY],
    ['took too long', FileErrorCode.TIMEOUT],
    ['could not read the file', FileErrorCode.SOURCE_CORRUPT],
  ])('a worker that %s is a failed file', async (_name, errorCode) => {
    worker.answer = () => ({ header: { ok: false, errorCode } });

    expect(await first()).toMatchObject({ errorCode });
    expect(target.auth.reasons).toEqual([undefined]);
  });

  it('down or answering nonsense is ENGINE_UNAVAILABLE', async () => {
    worker.answer = () => 500;
    expect(await first()).toMatchObject({ errorCode: 'ENGINE_UNAVAILABLE' });

    state.workerUrl = 'http://127.0.0.1:1';
    expect(await first()).toEqual({ ok: false, format: 'json', errorCode: 'ENGINE_UNAVAILABLE' });
    // It did take the first job; the second one it never got, which is our outage.
    expect(target.auth.reasons).toEqual([undefined, 'BUSY']);
  });

  it('a switched-off engine and an impossible conversion are told apart, with no job sent', async () => {
    expect(await first({ outputFormats: ['mp3'] })).toMatchObject({
      errorCode: 'UNSUPPORTED_FORMAT',
      errorParams: { format: 'mp3' },
    });

    await target.set({ 'convert.enabled': 'false' });
    expect(await first()).toMatchObject({ errorCode: 'ENGINE_UNAVAILABLE' });
    expect(worker.calls).toEqual([]);
    expect(target.auth.reserved).toEqual([]);
  });

  it('a caller that hangs up stops the job, keeps nothing and pays nothing', async () => {
    worker.answer = () => null;
    const controller = new AbortController();
    const call = target.call(request(), { signal: controller.signal });
    call.catch(() => {});
    await vi.waitFor(() => expect(worker.calls).toHaveLength(1));

    controller.abort();

    await expect(call).rejects.toThrow();
    await vi.waitFor(() => {
      expect(worker.hangups).toBe(1);
      expect([...target.auth.holds.values()]).toEqual(['RELEASED']);
      // Not a failed file: it must not count towards the hourly cap on failures.
      expect(target.auth.reasons).toEqual(['CANCELLED']);
      expect(readdirSync(temporary)).toEqual([]);
    });
    expect(stored()).toEqual([]);
  });
});

describe('the daily allowance', () => {
  it('a used-up allowance starts no job and says the numbers', async () => {
    target.auth.denied = { reason: 'FEATURE_TRIAL_EXHAUSTED', used: 5, limit: 5, window: null };

    expect(await first()).toEqual({
      ok: false,
      format: 'json',
      errorCode: 'PLAN_LIMIT',
      errorParams: { reason: 'FEATURE_TRIAL_EXHAUSTED', used: 5, limit: 5 },
    });
    expect(worker.calls).toEqual([]);
  });

  it('a repeated delivery gets the same files, made and counted once', async () => {
    const made = await first();
    const again = await first();

    expect(again).toEqual(made);
    expect(worker.calls).toHaveLength(1);
    expect(stored()).toHaveLength(1);
  });

  it('a repeated delivery whose answer is no longer kept says so instead of making it again', async () => {
    await first();
    target.redis.clear();

    expect(await first()).toMatchObject({
      errorCode: 'EXPIRED',
      errorParams: { reason: 'already_finished' },
    });
    expect(worker.calls).toHaveLength(1);
  });

  it('a second delivery while the first still runs is answered busy', async () => {
    target.auth.holds.set('file:message-1:0:0', 'RESERVED');

    expect(await first()).toMatchObject({
      errorCode: 'BUSY',
      errorParams: { reason: 'already_running' },
    });
    expect(target.auth.holds.get('file:message-1:0:0')).toBe('RESERVED');
  });

  it('a repeated delivery whose kept answer cannot be read never makes the file again', async () => {
    await first();
    vi.spyOn(target.redis, 'get').mockImplementation(() => {
      throw new Error('redis is down');
    });

    expect(await first()).toMatchObject({ errorCode: 'BUSY' });
    expect(worker.calls).toHaveLength(1);
    expect(stored()).toHaveLength(1);
    expect(target.auth.holds.get('file:message-1:0:0')).toBe('CONSUMED');
  });

  it('settles the hold the caller took before, and reserves nothing itself', async () => {
    const reservation = { userMessageId: 'message-1', operationIndex: 0, regenerateCounter: 0 };
    target.auth.holds.set('hold-of-chat', 'RESERVED');

    expect(await first({ reservation: { ...reservation, holdId: 'hold-of-chat' } })).toMatchObject({
      ok: true,
    });
    expect([...target.auth.holds]).toEqual([['hold-of-chat', 'CONSUMED']]);
    expect(target.auth.reserved).toEqual([]);

    expect(await first({ reservation: { ...reservation, holdId: null } })).toMatchObject({
      ok: true,
    });
    expect(target.auth.reserved).toEqual([]);
  });

  it('names the finished file of a counted hold when its answer was lost, to its owner only', async () => {
    const slot = { userMessageId: 'message-1', operationIndex: 0, regenerateCounter: 0 };
    const finished = async (patch: Record<string, string | number> = {}): Promise<unknown> => {
      const asked = Object.entries({ userId: 'user-1', ...slot, ...patch });
      const query = new URLSearchParams(asked.map(([key, value]) => [key, String(value)]));
      const answer = await fetch(`${target.url}/finished?${query.toString()}`, {
        headers: { Authorization: `Service ${TOKEN}` },
      });
      return answer.json();
    };
    target.auth.holds.set('hold-of-chat', 'RESERVED');
    expect(await finished()).toEqual({ result: null });

    const made = await first({ reservation: { ...slot, holdId: 'hold-of-chat' } });

    expect(made).toMatchObject({ ok: true });
    expect(await finished()).toEqual({ result: made });
    expect(await finished({ userId: 'user-2' })).toEqual({ result: null });
    expect(await finished({ operationIndex: 1 })).toEqual({ result: null });
    const open = await fetch(`${target.url}/finished?userId=user-1`);
    expect(open.status).toBe(401);
  });

  it('gives the hold of the caller back when no file came of it', async () => {
    const reservation = { userMessageId: 'message-1', operationIndex: 0, regenerateCounter: 0 };
    target.auth.holds.set('hold-of-chat', 'RESERVED');
    worker.answer = () => 422;

    await first({ reservation: { ...reservation, holdId: 'hold-of-chat' } });

    expect([...target.auth.holds]).toEqual([['hold-of-chat', 'RELEASED']]);
  });

  it('takes one hold for one output format only', async () => {
    const reservation = { userMessageId: 'message-1', operationIndex: 0, regenerateCounter: 0 };
    const answer = await target.call(
      request({
        reservation: { ...reservation, holdId: 'hold-of-chat' },
        outputFormats: ['json', 'xlsx'],
      }),
    );
    expect(answer.status).toBe(400);
  });

  it('works uncounted when auth-service cannot reserve (ADR-110)', async () => {
    target.auth.cannotReserve = true;

    expect(await first()).toMatchObject({ ok: true });
    expect(target.auth.holds.size).toBe(0);
  });

  it('refuses an account that may not use files, and one whose rights cannot be read', async () => {
    target.auth.permissions = [];
    expect(await first()).toMatchObject({
      errorCode: 'PLAN_LIMIT',
      errorParams: { reason: 'files_not_allowed' },
    });

    target.auth.isDown = true;
    expect(await first()).toMatchObject({
      errorCode: 'BUSY',
      errorParams: { reason: 'permissions_unread' },
    });
    expect(clamd.scans).toBe(0);
  });
});

describe('limits', () => {
  const numbered = (
    operationIndex: number,
    patch: Record<string, unknown> = {},
  ): Record<string, unknown> =>
    request({
      reservation: { userMessageId: 'm', operationIndex, regenerateCounter: 0 },
      ...patch,
    });
  /** Fills both places of the user with jobs that end only when told to. */
  const fillPlaces = async (): Promise<{ end: (() => void)[]; running: Promise<unknown>[] }> => {
    const end: (() => void)[] = [];
    worker.answer = () => new Promise((resolve) => end.push(() => resolve(oneJson)));
    const running = [target.call(numbered(0)), target.call(numbered(1))];
    await vi.waitFor(() => expect(end).toHaveLength(2));
    return { end, running };
  };

  it('a third request of a user waits for a place and is made; another user does not wait for it', async () => {
    target.put({ id: 'other', userId: 'user-2', filename: 'x.csv', bytes: CSV });
    const { end, running } = await fillPlaces();

    const third = target.call(numbered(2));
    const other = target.call(numbered(3, { userId: 'user-2', sources: [{ fileId: 'other' }] }));
    await vi.waitFor(() => expect(end).toHaveLength(3));
    expect(worker.calls).toHaveLength(3);
    for (const finish of end) {
      finish();
    }
    await Promise.all([...running, other]);
    await vi.waitFor(() => expect(end).toHaveLength(4));
    end.at(3)?.();

    expect((await third).body.results[0]).toMatchObject({ ok: true });
  });

  it('while it waits it holds no copy of the file and no daily slot', async () => {
    const { end, running } = await fillPlaces();
    const [scans, folders] = [clamd.scans, readdirSync(temporary)];

    const third = target.call(numbered(2));
    await vi.waitFor(() => expect(logged.join(' ')).toContain('waits for a place'));

    expect(clamd.scans).toBe(scans);
    expect(readdirSync(temporary)).toEqual(folders);
    // The first two were sent together, so either may have come first.
    expect(target.auth.reserved).toHaveLength(2);
    expect(new Set(target.auth.reserved)).toEqual(new Set(['file:m:0:0', 'file:m:1:0']));
    for (const finish of end) {
      finish();
    }
    await vi.waitFor(() => expect(end).toHaveLength(3));
    end.at(2)?.();
    await Promise.all([...running, third]);
  });

  it('is busy only after the longest wait, with nothing reserved', async () => {
    await target.set({ 'file.transform.maxWaitMs': '50' });
    const { end, running } = await fillPlaces();

    expect((await target.call(numbered(2))).body.results[0]).toMatchObject({
      errorCode: 'BUSY',
      errorParams: { reason: 'user_full' },
    });
    expect(target.auth.reserved).toHaveLength(2);
    for (const finish of end) {
      finish();
    }
    await Promise.all(running);
  });

  it('a waiting caller that hangs up is never worked on', async () => {
    const { end, running } = await fillPlaces();
    const controller = new AbortController();
    const third = target.call(numbered(2), { signal: controller.signal });
    third.catch(() => {});
    await vi.waitFor(() => expect(logged.join(' ')).toContain('waits for a place'));

    controller.abort();
    await expect(third).rejects.toThrow();
    await vi.waitFor(() => expect(logged.join(' ')).toContain('no place'));
    for (const finish of end) {
      finish();
    }
    await Promise.all(running);

    worker.answer = () => oneJson;
    expect((await target.call(numbered(4))).body.results[0]).toMatchObject({ ok: true });
    // The first two were sent together, so either may have come first.
    expect(target.auth.reserved).toHaveLength(3);
    expect(new Set(target.auth.reserved.slice(0, 2))).toEqual(
      new Set(['file:m:0:0', 'file:m:1:0']),
    );
    expect(target.auth.reserved[2]).toBe('file:m:4:0');
  });

  it('a shutdown answers the waiting callers', async () => {
    const { end, running } = await fillPlaces();
    const third = target.call(numbered(2));
    await vi.waitFor(() => expect(logged.join(' ')).toContain('waits for a place'));

    target.app.get(TransformSlotsManager).onModuleDestroy();

    expect((await third).body.results[0]).toMatchObject({ errorCode: 'BUSY' });
    for (const finish of end) {
      finish();
    }
    await Promise.all(running);
  });

  it('refuses too many formats and too much input before any byte is read', async () => {
    await target.set({ 'file.transform.maxFormats': '1', 'convert.maxInputBytes': '1048576' });
    target.put({ id: 'big', filename: 'big.csv', bytes: CSV, sizeBytes: 1_048_577 });

    expect(await first({ outputFormats: ['json', 'tsv'] })).toMatchObject({
      errorCode: 'LIMIT_EXCEEDED',
      errorParams: { limit: 'outputFormats', got: 2, max: 1 },
    });
    expect(await first({ sources: [{ fileId: 'big' }] })).toMatchObject({
      errorCode: 'LIMIT_EXCEEDED',
      errorParams: { limit: 'inputBytes', got: 1_048_577, max: 1_048_576 },
    });
    expect(clamd.scans).toBe(0);
  });
});

describe('the route itself', () => {
  it('needs the service token', async () => {
    const anonymous = await target.call(request(), { headers: { Authorization: '' } });
    const wrong = await target.call(request(), { headers: { Authorization: 'Service nope' } });

    expect([anonymous.status, wrong.status]).toEqual([401, 401]);
    expect((await fetch(`${target.url}/capabilities`)).status).toBe(401);
    expect(clamd.scans).toBe(0);
  });

  it.each([
    ['nothing to work on', { sources: [] }],
    ['an unknown field', { extra: 1 }],
    ['an unknown format', { outputFormats: ['exe'] }],
    ['an action that is not file work', { action: 'delete_files' }],
    ['an operation that does not exist', { ops: [{ type: 'run_shell' }] }],
    [
      'a negative slot',
      { reservation: { userMessageId: 'm', operationIndex: -1, regenerateCounter: 0 } },
    ],
  ])('400 for %s', async (_label, patch) => {
    expect((await target.call(request(patch))).status).toBe(400);
  });

  it('tells a caller what is on and how long to wait', async () => {
    const read = async () =>
      (await (
        await fetch(`${target.url}/capabilities`, {
          headers: { Authorization: `Service ${TOKEN}` },
        })
      ).json()) as { engines: string[]; maxFormats: number; maxWaitMsPerFormat: number };
    const before = await read();
    await target.set({ 'convert.enabled': 'false' });

    expect(before.engines).toContain('data');
    expect(before.maxFormats).toBe(4);
    // The wait for a place, the worker's own queue, the job, the transfer and the check of the file. A caller that
    // waits this long never gives up on honest work, and the sum stays below `chat.fileTurnMaxWaitMs` (540 s).
    expect(before.maxWaitMsPerFormat).toBe(60_000 + 60_000 + 120_000 + 120_000 + 20_000);
    expect(before.maxWaitMsPerFormat).toBeLessThan(540_000);
    expect((await read()).engines).toEqual([]);
  });

  it('cleans the name whoever proposed it', async () => {
    const result = await first({ outputName: '../../etc/pass\u202Ewd.exe\u0000.json' });

    expect(result).toMatchObject({ ok: true });
    const name = result?.ok === true ? (result.outputs[0]?.filename ?? '') : '';
    expect(name).toMatch(/\.json$/u);
    expect(name).not.toMatch(/[/\\\u202E\0]|\.\.|\.exe/u);
  });

  it('never logs, stores or answers a password, a file name or the content', async () => {
    const password = 'open sesame 42';
    target.put({
      id: 'source',
      filename: 'jane-doe-salary.pdf',
      mimeType: 'application/pdf',
      bytes: '%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF',
    });
    worker.answer = () => ({ header: { ok: false, errorCode: FileErrorCode.WRONG_PASSWORD } });

    const { body } = await target.call(
      request({
        action: 'edit',
        outputFormats: ['pdf'],
        ops: [{ type: 'password', mode: 'remove', passwordRef: 'password' }],
        secrets: { password },
      }),
    );

    expect(body.results[0]).toMatchObject({ errorCode: 'WRONG_PASSWORD' });
    expect(JSON.stringify(worker.calls[0]?.header)).toContain(password);
    expect(logged.length).toBeGreaterThan(0);
    const traces = [logged.join('\n'), JSON.stringify(body), JSON.stringify([...target.redis])];
    for (const trace of traces) {
      expect(trace).not.toContain(password);
      expect(trace).not.toContain('jane-doe');
    }
  });
});
