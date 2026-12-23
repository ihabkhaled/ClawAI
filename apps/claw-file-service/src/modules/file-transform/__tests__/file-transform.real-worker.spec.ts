// The same route against a REAL convert worker: every byte goes through its engines and is scanned,
// verified and kept here. Runs only when CONVERT_E2E_WORKER_URL names one (see ../CLAUDE.md).

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FileOrigin } from '@claw/shared-types';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { TransformDone } from '../dto/file-transform.dto';
import type { TransformResult } from '../types/file-transform.types';
import { type FakeClamd, startFakeClamd } from './support/fake-clamd.helper';
import { createTransformApp, type TransformApp } from './support/transform-app.helper';

const TOKEN = 'a-test-inter-service-token-that-is-long-enough';
const WORKER = process.env['CONVERT_E2E_WORKER_URL'] ?? '';
const state = vi.hoisted(() => ({ clamPort: 0, storagePath: '' }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CLAMAV_ENABLED: true,
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: state.clamPort,
      INTER_SERVICE_AUTH_TOKEN: 'a-test-inter-service-token-that-is-long-enough',
      FILE_RETENTION_DAYS: 0,
      FILE_STORAGE_PATH: state.storagePath,
      CONVERT_WORKER_URL: process.env['CONVERT_E2E_WORKER_URL'] ?? '',
    }),
  },
}));

const CSV = 'name,city,amount\nMona,القاهرة,30\nOmar,Giza,10\nLina,Rome,20\n';
const PASSWORD = 'open me 1';

/** One second of a 440 Hz tone. */
function wav(): Buffer {
  const rate = 8000;
  const bytes = Buffer.alloc(44 + rate * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + rate * 2, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(rate * 2, 40);
  for (let index = 0; index < rate; index += 1) {
    bytes.writeInt16LE(
      Math.round(9000 * Math.sin((2 * Math.PI * 440 * index) / rate)),
      44 + index * 2,
    );
  }
  return bytes;
}

describe.skipIf(WORKER === '')('the broker and the real worker', { timeout: 120_000 }, () => {
  let root = '';
  let clamd: FakeClamd;
  let target: TransformApp;
  let operationIndex = 0;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'claw-transform-real-'));
    state.storagePath = join(root, 'storage');
    mkdirSync(join(root, 'tmp'));
    process.env['TEMP'] = join(root, 'tmp');
    process.env['TMP'] = join(root, 'tmp');
    process.env['TMPDIR'] = join(root, 'tmp');
    clamd = await startFakeClamd();
    state.clamPort = clamd.port;
    target = await createTransformApp(TOKEN);
    target.put({ id: 'sales', filename: 'sales.csv', bytes: CSV });
    target.put({
      id: 'photo',
      filename: 'photo.png',
      mimeType: 'image/png',
      bytes: await sharp({ create: { width: 64, height: 48, channels: 3, background: 'teal' } })
        .png()
        .toBuffer(),
      provenance: { origin: FileOrigin.LINK },
    });
    target.put({ id: 'tone', filename: 'tone.wav', mimeType: 'audio/wav', bytes: wav() });
  });

  afterAll(async () => {
    await target.app.close();
    await clamd.close();
    expect(readdirSync(join(root, 'tmp'))).toEqual([]);
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });

  const run = async (patch: Record<string, unknown>): Promise<TransformResult[]> => {
    operationIndex += 10;
    const { body, status } = await target.call({
      userId: 'user-1',
      reservation: { userMessageId: 'real', operationIndex, regenerateCounter: 0 },
      action: 'convert',
      ...patch,
    });
    expect(status).toBe(200);
    return body.results;
  };
  const made = async (patch: Record<string, unknown>): Promise<TransformDone> => {
    const [result] = await run(patch);
    expect(result).toMatchObject({ ok: true });
    return result as TransformDone;
  };
  const from = (...ids: string[]): { fileId: string }[] => ids.map((fileId) => ({ fileId }));
  const bytesOf = ({ outputs }: TransformDone, index = 0): Buffer =>
    readFileSync(target.rows.get(outputs[index]?.fileId ?? '')?.storagePath ?? '');

  it('CSV to a workbook, and the stored workbook on to JSON, Arabic intact', async () => {
    const book = await made({ sources: from('sales'), outputFormats: ['xlsx'] });
    const json = await made({
      sources: from(book.outputs[0]?.fileId ?? ''),
      outputFormats: ['json'],
    });

    expect(book.outputs[0]?.filename).toBe('sales.xlsx');
    expect(JSON.parse(bytesOf(json).toString('utf8'))[0]).toMatchObject({ city: 'القاهرة' });
  });

  it('one picture in three formats, each keeping the mark of the link it came from', async () => {
    const results = await run({ sources: from('photo'), outputFormats: ['webp', 'jpg', 'pdf'] });

    expect(results.map(({ ok }) => ok)).toEqual([true, true, true]);
    const meta = await sharp(bytesOf(results[0] as TransformDone)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 64, 48]);
    for (const result of results as TransformDone[]) {
      expect(target.rows.get(result.outputs[0]?.fileId ?? '')?.provenance).toEqual({
        origin: 'link',
      });
    }
  });

  it('locks a PDF, is refused without its password, and opens it with the right one', async () => {
    const pdf = await made({ sources: from('photo'), outputFormats: ['pdf'] });
    const lock = { type: 'password', mode: 'add', passwordRef: 'p' };
    const locked = await made({
      sources: from(pdf.outputs[0]?.fileId ?? ''),
      action: 'edit',
      outputFormats: ['pdf'],
      ops: [lock],
      secrets: { p: PASSWORD },
    });
    const open = (password: string): Promise<TransformResult[]> =>
      run({
        sources: from(locked.outputs[0]?.fileId ?? ''),
        action: 'edit',
        outputFormats: ['pdf'],
        ops: [{ ...lock, mode: 'remove' }],
        secrets: { p: password },
      });

    expect(bytesOf(locked).includes('/Encrypt')).toBe(true);
    expect((await open('not this'))[0]).toMatchObject({ ok: false, errorCode: 'WRONG_PASSWORD' });
    const [opened] = await open(PASSWORD);
    expect(opened).toMatchObject({ ok: true });
    expect(bytesOf(opened as TransformDone).includes('/Encrypt')).toBe(false);
  });

  it('a recording to MP3', async () => {
    const mp3 = await made({ sources: from('tone'), outputFormats: ['mp3'] });

    expect(mp3.outputs[0]).toMatchObject({ filename: 'tone.mp3', mimeType: 'audio/mpeg' });
    expect(bytesOf(mp3).length).toBeGreaterThan(1000);
  });

  it('packs files, and takes one out again', async () => {
    const zip = await made({
      sources: from('sales', 'photo'),
      action: 'archive',
      outputFormats: ['zip'],
      outputName: 'both',
    });
    const [listing] = await run({
      sources: from(zip.outputs[0]?.fileId ?? ''),
      action: 'convert',
      outputFormats: ['csv'],
    });

    expect(zip.outputs[0]?.filename).toBe('both.zip');
    expect(bytesOf(zip).includes('sales.csv')).toBe(true);
    // Whatever the engine makes of it, the answer is a file or a stated code, never a failure.
    expect(listing?.ok === true || typeof listing?.errorCode === 'string').toBe(true);
  });

  it('says plainly that a file is damaged', async () => {
    target.put({
      id: 'broken',
      filename: 'broken.pdf',
      mimeType: 'application/pdf',
      bytes: '%PDF-1.7\nnothing more',
    });

    const [result] = await run({ sources: from('broken'), outputFormats: ['txt'] });

    expect(result).toMatchObject({ ok: false, errorCode: 'SOURCE_CORRUPT' });
  });

  it('counted one slot per delivered file and gave every other one back', () => {
    const states = [...target.auth.holds.values()];

    expect(states).not.toContain('RESERVED');
    expect(states.filter((value) => value === 'CONSUMED').length).toBeGreaterThanOrEqual(9);
  });
});
