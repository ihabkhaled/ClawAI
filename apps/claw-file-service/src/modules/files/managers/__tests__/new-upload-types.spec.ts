// The upload types the file engines need: accepted when the bytes are what they say, refused when not,
// through the real security pipeline and the real text reader. ClamAV is the only thing faked.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import JSZip from 'jszip';
import { vi } from 'vitest';

import { extractTextFromOpenDocument } from '../../../../common/utilities/ooxml-parser.utility';
import type { ClamavClient } from '../../../../infrastructure/clamav/clamav.client';
import { ALLOWED_MIME_TYPES } from '../../types/files.types';
import { FileProcessingManager } from '../file-processing.manager';
import { FileSecurityManager } from '../file-security.manager';

const { state } = vi.hoisted(() => ({ state: { bytes: Buffer.alloc(0) as Buffer } }));
vi.mock('../../../../common/utilities', () => ({ readStoredFile: vi.fn(async () => state.bytes) }));

const ODS = 'application/vnd.oasis.opendocument.spreadsheet';
const ODF_XML = `<?xml version="1.0"?><office:document-content><table:table-row><table:table-cell><text:p>City</text:p></table:table-cell><table:table-cell><text:p>People &amp; pets</text:p></table:table-cell></table:table-row><text:h>Title</text:h><text:p>one<text:tab/>two<text:line-break/>three</text:p></office:document-content>`;

async function openDocument(mimeType: string): Promise<Buffer> {
  return new JSZip()
    .file('mimetype', mimeType, { compression: 'STORE' })
    .file('content.xml', ODF_XML)
    .generateAsync({ type: 'nodebuffer' });
}
const text = (value: string): Buffer => Buffer.from(value);
const PARQUET = Buffer.concat([text('PAR1'), Buffer.alloc(40, 7), text('PAR1')]);

const security = new FileSecurityManager({
  scan: async () => ({ clean: true, details: 'OK' }),
} as unknown as ClamavClient);
const passes = async (mimeType: string, bytes: Buffer): Promise<boolean> =>
  (await security.runAllChecks('file', mimeType, bytes)).passed;

/** What the row keeps as the file's text, through the real text reader. */
async function textOf(mimeType: string, bytes: Buffer): Promise<unknown> {
  state.bytes = bytes;
  const saveExtractionResult = vi.fn(async (_id: string, _result: object) => ({}));
  const repository = { updateIngestionStatus: vi.fn(async () => ({})), saveExtractionResult };
  const manager = new FileProcessingManager(
    repository as never,
    { createMany: vi.fn(async () => 1), deleteByFileId: vi.fn() } as never,
    { publish: vi.fn() } as never,
    {} as never,
  );
  const file = { id: 'f1', userId: 'u1', filename: 'a.bin', mimeType, storagePath: '/x' };
  await manager.processFile(file as never);
  return (saveExtractionResult.mock.calls[0]?.[1] as { extractedText?: unknown }).extractedText;
}

describe('new upload types', () => {
  it.each<[string, Buffer | string]>([
    ['application/vnd.apache.parquet', PARQUET],
    ['text/calendar', '\uFEFFBEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR'],
    ['text/vcard', 'BEGIN:VCARD\nFN:Ada\nEND:VCARD'],
    ['text/vtt', 'WEBVTT\n\n00:00.000 --> 00:01.000\nhi'],
    ['application/x-subrip', '1\n00:00:00,000 --> 00:00:01,000\nhi'],
    ['application/x-ipynb+json', ' {"cells": []}'],
  ])('%s: the right bytes pass and other bytes do not', async (mimeType, bytes) => {
    expect(ALLOWED_MIME_TYPES).toContain(mimeType);
    expect(await passes(mimeType, Buffer.from(bytes))).toBe(true);
    expect(await passes(mimeType, text('just some words'))).toBe(false);
    expect(await passes(mimeType, Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0]))).toBe(false);
  });

  it.each([
    ['text/calendar', 'BEGIN:VCALENDAR\r\nSUMMARY:Déjeuner\r\nEND:VCALENDAR'],
    ['text/vcard', 'BEGIN:VCARD\nFN:Zoë\nEND:VCARD'],
    ['text/vtt', 'WEBVTT\n\n00:00.000 --> 00:01.000\nمرحبا'],
    ['application/x-subrip', '1\r\n00:00:00,000 --> 00:00:01,000\r\nمرحبا'],
  ])('%s saved as UTF-16 passes and is read as its words', async (mimeType, words) => {
    const little = Buffer.from(`\uFEFF${words}`, 'utf16le');
    for (const bytes of [little, Buffer.from(little).swap16()]) {
      expect(await passes(mimeType, bytes)).toBe(true);
      expect(await textOf(mimeType, bytes)).toBe(words);
    }
  });

  it.each([
    ['other words', Buffer.from('\uFEFFjust some words', 'utf16le')],
    ['a mark and then a program', Buffer.from([0xff, 0xfe, 0x4d, 0x5a, 0x90, 0, 3, 0])],
    [
      'the marker and then zero bytes',
      Buffer.concat([Buffer.from('\uFEFFBEGIN:VCALENDAR', 'utf16le'), Buffer.alloc(64)]),
    ],
    ['UTF-16 without its mark', Buffer.from('BEGIN:VCALENDAR', 'utf16le')],
    ['a mark alone', Buffer.from([0xfe, 0xff])],
  ])('a calendar that is %s is refused', async (_name, bytes) => {
    expect(await passes('text/calendar', bytes)).toBe(false);
  });

  it('a Parquet file must end as it starts: a cut one is refused', async () => {
    expect(await passes('application/vnd.apache.parquet', PARQUET.subarray(0, -1))).toBe(false);
    expect(await passes('application/vnd.apache.parquet', text('PAR1PAR1'))).toBe(false);
  });

  it('an OpenDocument sheet passes as what it is, and not as another kind', async () => {
    const sheet = await openDocument(ODS);

    expect(ALLOWED_MIME_TYPES).toContain(ODS);
    expect(await passes(ODS, sheet)).toBe(true);
    expect(await passes('application/vnd.oasis.opendocument.text', sheet)).toBe(false);
    expect(await passes('application/epub+zip', sheet)).toBe(false);
  });

  it('reads the words of an OpenDocument file, cells apart and rows on their own line', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'claw-odf-'));
    try {
      const file = join(folder, 'a.ods');
      writeFileSync(file, await openDocument(ODS));

      expect(await extractTextFromOpenDocument(file)).toBe(
        'City\tPeople & pets\nTitle\none\ttwo\nthree',
      );
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.each(['application/epub+zip', 'application/vnd.apache.parquet'])(
    '%s is never shown to a model as raw bytes: the text says it was not read',
    async (mimeType) => {
      state.bytes = PARQUET;
      const saveExtractionResult = vi.fn(async () => ({}));
      const repository = { updateIngestionStatus: vi.fn(async () => ({})), saveExtractionResult };
      const manager = new FileProcessingManager(
        repository as never,
        { createMany: vi.fn(async () => 1), deleteByFileId: vi.fn() } as never,
        { publish: vi.fn() } as never,
        {} as never,
      );

      await manager.processFile({
        id: 'f1',
        userId: 'u1',
        filename: 'a.bin',
        mimeType,
        storagePath: '/x',
      } as never);

      const saved = (saveExtractionResult.mock.calls as unknown as [string, unknown][])[0]?.[1];
      expect(saved).toMatchObject({ status: 'COMPLETED' });
      expect(JSON.stringify(saved)).not.toContain('PAR1');
      expect(JSON.stringify(saved)).toMatch(/not|can/iu);
    },
  );
});
