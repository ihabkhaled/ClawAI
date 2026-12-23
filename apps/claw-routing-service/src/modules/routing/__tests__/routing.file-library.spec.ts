import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FileAction,
  FileDestination,
  FileInputFamily,
  FileMissing,
  FileOpType,
} from '@claw/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppConfig } from '../../../app/config/app.config';
import { TurnIntentInternalController } from '../controllers/turn-intent-internal.controller';
import { TurnIntentManager } from '../managers/turn-intent.manager';
import { TurnIntentService } from '../services/turn-intent.service';
import type { FileManifest, FileUnderstandingLimits } from '../types/file-understanding.types';
import type { TurnIntentAnswer } from '../types/turn-intent.types';
import { fallbackFileIntent } from '../utilities/file-fallback.utility';
import { parseFileManifest } from '../utilities/file-manifest.utility';
import { applyFileIntent, buildTurnIntentPrompt } from '../utilities/turn-intent.utility';

const limits: FileUnderstandingLimits = {
  enabled: true,
  maxOps: 3,
  maxSources: 10,
  askConfidence: 0.6,
  fallbackMaxChars: 160,
  fallbackMaxWords: 8,
  fallbackMaxCreateWords: 30,
};

const manifestOf = (...items: [string, string][]): FileManifest =>
  parseFileManifest({ items: items.map(([handle, name]) => ({ handle, name })) }) as FileManifest;

const NONE = manifestOf();
const PDF = manifestOf(['ATT1', 'report.pdf']);
const TWO = manifestOf(['FILE1', 'cover.png'], ['FILE2', 'report.pdf']);

const gate = (
  file: Record<string, unknown>,
  manifest: FileManifest,
  intent: TurnIntentAnswer['intent'] = 'FILE',
): TurnIntentAnswer =>
  applyFileIntent(
    {
      intent,
      fileFormat: null,
      confidence: 0.9,
      file: { sources: [], outputFormats: [], language: 'en', ...file },
    },
    { message: 'x', fileManifest: manifest },
    limits,
  );

describe('finding, deleting and sending stored files', () => {
  it('reads a library search and starts no generator for it', () => {
    const out = gate(
      {
        action: 'search_files',
        library: { name: 'budget', kind: 'pdf', createdAfter: '2026-12-01', createdBefore: 'soon' },
      },
      NONE,
    );
    expect(out.intent).toBe('TEXT');
    expect(out.fileIntent).toMatchObject({
      action: FileAction.SEARCH_FILES,
      sources: [],
      library: { name: 'budget', kind: FileInputFamily.PDF, createdAfter: '2026-12-01' },
    });
    expect(out.fileIntent?.library).not.toHaveProperty('createdBefore');
  });

  it('deletes a named file or a described one, and asks when neither is given', () => {
    expect(gate({ action: 'delete_files', sources: ['FILE2'] }, TWO).fileIntent).toMatchObject({
      action: FileAction.DELETE_FILES,
      sources: ['FILE2'],
    });
    expect(
      gate({ action: 'delete_files', library: { name: 'old' } }, TWO).fileIntent,
    ).toMatchObject({ action: FileAction.DELETE_FILES, library: { name: 'old' } });
    expect(gate({ action: 'delete_files' }, TWO).fileIntent).toMatchObject({
      action: FileAction.ASK,
      ambiguity: { missing: FileMissing.SOURCE, choices: ['cover.png', 'report.pdf'] },
    });
    expect(gate({ action: 'delete_files', sources: ['FILE9'] }, TWO).fileIntent?.action).toBe(
      FileAction.ASK,
    );
  });

  it('never deletes a link', () => {
    const link = manifestOf(['LINK1', 'https://example.com/a.pdf']);
    expect(gate({ action: 'delete_files' }, link).fileIntent?.action).toBe(FileAction.ASK);
  });

  it('sends the one file of the chat and keeps the destination', () => {
    const out = gate({ action: 'send_file', destination: 'DRIVE' }, PDF, 'TEXT');
    expect(out.intent).toBe('TEXT');
    expect(out.fileIntent).toMatchObject({
      action: FileAction.SEND_FILE,
      sources: ['ATT1'],
      destination: FileDestination.DRIVE,
    });
    expect(gate({ action: 'send_file' }, PDF).fileIntent).not.toHaveProperty('destination');
    expect(
      gate({ action: 'convert', outputFormats: ['png'], destination: 'EMAIL' }, PDF).fileIntent,
    ).not.toHaveProperty('destination');
  });

  it('drops an address or an id a model adds to a send', () => {
    const out = gate(
      { action: 'send_file', sources: ['ATT1'], destination: 'someone@example.com' },
      PDF,
    );
    expect(JSON.stringify(out.fileIntent)).not.toContain('example.com');
  });

  it('speaks a text answer instead of writing a document', () => {
    const spoken = gate({ action: 'convert', sources: ['THREAD'], outputFormats: ['mp3'] }, NONE);
    expect(spoken.intent).toBe('AUDIO_SPEECH');
    const song = gate({ action: 'create', outputFormats: ['mp3'] }, NONE, 'AUDIO_MUSIC');
    expect(song.intent).toBe('AUDIO_MUSIC');
    const video = manifestOf(['ATT1', 'clip.mp4']);
    expect(
      gate({ action: 'convert', sources: ['ATT1'], outputFormats: ['mp3'] }, video).intent,
    ).toBe('FILE');
  });
});

const read = (message: string, manifest: FileManifest, previousTurnKind?: string) =>
  fallbackFileIntent({ message, manifest, previousTurnKind }, limits);

const PHOTO = manifestOf(['ATT1', 'photo.png']);

describe('"smaller" with no model', () => {
  it.each([
    'smaller',
    'make it smaller please',
    'صغرها',
    'صغره لو سمحت',
    'اضغطها',
    'کوچکترش کن',
    'mach es kleiner',
    'más pequeño',
    'plus petit svp',
    'più piccolo',
    'reduz',
    'уменьши',
    'छोटा करो',
    '小さくして',
    'เล็กลง',
    '小一点',
    '줄여줘',
  ])('compresses the one picture: %s', (message) => {
    expect(read(message, PHOTO)).toMatchObject({
      action: FileAction.EDIT,
      sources: ['ATT1'],
      outputFormats: ['png'],
      ops: [{ type: FileOpType.COMPRESS }],
    });
  });

  it.each([
    'the smaller one looks better',
    'make the title smaller',
    "don't make it smaller",
    'why is it smaller',
    'صغر العنوان',
  ])('leaves anything else to a model: %s', (message) => {
    expect(read(message, PHOTO)).toBeNull();
  });

  it('does nothing for a document that has no smaller form, or with no file', () => {
    expect(read('smaller', manifestOf(['ATT1', 'notes.docx']))).toBeNull();
    expect(read('smaller', NONE, 'TEXT')).toBeNull();
  });
});

describe('the newest file after an answer that made one', () => {
  it('acts on it, and never picks one after a text answer', () => {
    expect(read('jpg', TWO, 'FILE')).toMatchObject({ sources: ['FILE1'], outputFormats: ['jpg'] });
    expect(read('smaller', TWO, 'IMAGE')).toMatchObject({ sources: ['FILE1'] });
    expect(read('jpg', TWO, 'TEXT')).toBeNull();
  });
});

const TOKEN = 'internal-token-for-this-spec';
let app: INestApplication | undefined;

async function post(
  body: unknown,
  manager: Partial<Record<'classify' | 'fallback', unknown>>,
  token = TOKEN,
): Promise<{ status: number; body: Record<string, unknown> }> {
  vi.spyOn(AppConfig, 'get').mockReturnValue({ INTER_SERVICE_AUTH_TOKEN: TOKEN } as never);
  const reference = await Test.createTestingModule({
    controllers: [TurnIntentInternalController],
    providers: [TurnIntentService, { provide: TurnIntentManager, useValue: manager }],
  }).compile();
  app = reference.createNestApplication();
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${String(port)}/internal/routing/turn-intent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Service ${token}` },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('POST internal/routing/turn-intent', () => {
  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.restoreAllMocks();
  });

  const request = {
    message: 'png',
    userId: 'u1',
    fileManifest: { items: [{ handle: 'ATT1', name: 'photo.heic' }] },
  };
  const fallback = (asked: Parameters<typeof fallbackFileIntent>[0]) =>
    fallbackFileIntent(asked, limits);

  it('answers with the classifier, billed to the sender', async () => {
    const classify = vi.fn(async () => ({
      intent: 'FILE',
      fileFormat: 'png',
      confidence: 0.9,
      fileIntent: { action: FileAction.CONVERT },
    }));
    const { status, body } = await post(request, { classify, fallback });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      turnIntent: { kind: 'FILE', source: 'MODEL', file: { action: 'convert' } },
    });
    expect(classify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' }));
  });

  it('reads a plain request itself when no model answers', async () => {
    const { body } = await post(request, { classify: vi.fn(async () => null), fallback });
    expect(body).toMatchObject({
      turnIntent: { source: 'HEURISTIC', file: { action: 'convert', sources: ['ATT1'] } },
    });
  });

  it('never sends a local-only turn to a model, and says null for plain talk', async () => {
    const classify = vi.fn();
    const local = await post(
      { ...request, message: 'hello', localOnly: true },
      { classify, fallback },
    );
    expect(local.body).toEqual({ turnIntent: null });
    expect(classify).not.toHaveBeenCalled();
  });

  it('refuses a caller without the service token', async () => {
    expect((await post(request, {}, 'wrong')).status).toBe(401);
  });

  it('refuses a request with no user', async () => {
    expect((await post({ message: 'png' }, {})).status).toBe(400);
  });
});

describe('drawings a program makes', () => {
  it('tells the model that a QR code or chart is a file, and keeps it one', () => {
    expect(buildTurnIntentPrompt({ message: 'qr code', fileManifest: NONE })).toContain(
      'A QR code',
    );
    const out = gate({ action: 'create', outputFormats: ['png'] }, NONE);
    expect(out.intent).toBe('FILE');
    expect(out.fileIntent).toMatchObject({ action: FileAction.CREATE, outputFormats: ['png'] });
  });

  it('leaves a painted picture to the picture lane', () => {
    const out = gate({ action: 'create', outputFormats: ['png'] }, NONE, 'IMAGE_GENERATE');
    expect(out.intent).toBe('IMAGE_GENERATE');
  });
});
