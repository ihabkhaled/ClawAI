// A send that names a file of another account was stored (2026-12-31), and publishing that chat then copied the
// foreign picture onto a public page. Driven over HTTP through the real controllers, guard and file client.

import { type AddressInfo } from 'node:net';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AttachmentInfoClient } from '../../clients/attachment-info.client';
import { ChatMessagesController } from '../../controllers/chat-messages.controller';
import { RuntimeV2RunController } from '../../controllers/runtime-v2-run.controller';
import { ChatMessagesService } from '../../services/chat-messages.service';
import { EffortOptionsService } from '../../services/effort-options.service';
import { FileDeliveryRecordService } from '../../services/file-delivery-record.service';
import { RuntimeV2RunService } from '../../services/runtime-v2-run.service';

const { httpRequest } = vi.hoisted(() => ({ httpRequest: vi.fn() }));

vi.mock('../../../../common/utilities', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  buildInterServiceAuthHeader: () => 'Service t',
  httpRequest,
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ FILE_SERVICE_URL: 'http://file:4006' }) },
}));

const NUL = String.fromCharCode(0);
const service = new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, {
  get: (target, name) =>
    typeof name === 'string' && name !== 'then' && !name.startsWith('on')
      ? (target[name] ??= vi.fn(async () => ({ id: 'ok' })))
      : undefined,
});
const start = vi.fn(async () => ({ runId: 'run' }));

let app: NestExpressApplication;
let baseUrl = '';

const post = async (path: string, body: object): Promise<{ status: number; code: unknown }> => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, code: ((await response.json()) as { code?: unknown }).code };
};

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    controllers: [ChatMessagesController, RuntimeV2RunController],
    providers: [
      AttachmentInfoClient,
      { provide: ChatMessagesService, useValue: service },
      { provide: FileDeliveryRecordService, useValue: {} },
      { provide: EffortOptionsService, useValue: {} },
      { provide: RuntimeV2RunService, useValue: { start } },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  app.use((request: object, _response: unknown, next: () => void) => {
    Reflect.set(request, 'user', { id: 'user-1' });
    next();
  });
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${String((app.getHttpServer() as { address: () => AddressInfo }).address().port)}/chat-messages`;
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  vi.clearAllMocks();
  // file-service: only `mine-*` belongs to user-1; it answers 500 to an id it cannot store.
  httpRequest.mockImplementation(async ({ url }: { url: string }) => {
    if (url.includes('%00')) return { ok: false, status: 500, data: {} };
    return /files\/mine-[^/]+\/ingestion-state\?userId=user-1$/u.test(url)
      ? { ok: true, status: 200, data: { mimeType: 'image/png' } }
      : { ok: false, status: 404, data: {} };
  });
});

describe('AttachmentOwnerGuard', () => {
  it.each([
    '',
    '/parallel',
    '/consensus',
    '/escalation-chain',
    '/repair',
    '/decompose',
    '/best-of-n',
    '/cost-ensemble',
    '/verify',
    '/role-pack',
    '/pipeline',
    '/runtime/runs',
  ])('refuses a foreign file on POST /chat-messages%s', async (path) => {
    expect(await post(path, { content: 'x', fileIds: ['mine-1', 'foreign-1'] })).toEqual({
      status: 404,
      code: 'ATTACHMENT_NOT_FOUND',
    });
  });

  it('accepts the sender’s own files, and a send without any asks nothing', async () => {
    const body = { threadId: 't', content: 'x' };
    expect((await post('', { ...body, fileIds: ['mine-1'], maskFileId: 'mine-2' })).status).toBe(
      201,
    );
    httpRequest.mockClear();
    expect((await post('', body)).status).toBe(201);
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('refuses a foreign image mask', async () => {
    const body = { threadId: 't', content: 'x', fileIds: ['mine-1'], maskFileId: 'foreign-1' };
    expect((await post('', body)).status).toBe(404);
  });

  it('checks the id that would be stored, not one hidden behind a NUL byte', async () => {
    const body = { threadId: 't', content: 'x', fileIds: [`foreign-1${NUL}`] };
    expect((await post('', body)).status).toBe(404);
    expect(service['createMessage']).not.toHaveBeenCalled();
  });

  it('keeps chat working while file-service is down: every reader of the file checks the owner', async () => {
    httpRequest.mockRejectedValue(new Error('down'));
    expect((await post('', { threadId: 't', content: 'x', fileIds: ['mine-1'] })).status).toBe(201);
  });

  it('leaves a malformed list to the validation', async () => {
    expect((await post('', { threadId: 't', content: 'x', fileIds: 'foreign-1' })).status).toBe(
      400,
    );
    const tooMany = Array.from({ length: 11 }, (_unused, index) => `foreign-${String(index)}`);
    expect((await post('', { threadId: 't', content: 'x', fileIds: tooMany })).status).toBe(400);
    expect(httpRequest).not.toHaveBeenCalled();
  });
});
