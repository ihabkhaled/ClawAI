// The client of file-service's scan endpoint: the contract (200 clean / 422 / 503), and every other answer as NO
// verdict, never a pass. Nothing but a category is logged.

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      FILE_SERVICE_URL: 'http://file-service:4005',
      INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(32),
    }),
  },
}));

import { Logger } from '@nestjs/common';

import { FileScanVerdict } from '../enums/file-scan-verdict.enum';
import { FileScanClient } from '../clients/file-scan.client';

const fetchMock = vi.fn();
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const declaration = { filename: 'capture.wav', mimeType: 'audio/wav' };
const scan = (client = new FileScanClient()) => client.scan(Buffer.from('bytes'), declaration);

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('FileScanClient', () => {
  it('posts the bytes as base64 with Service auth, a fixed name and no redirect', async () => {
    fetchMock.mockResolvedValue(json({ clean: true }));
    await expect(scan()).resolves.toBe(FileScanVerdict.CLEAN);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('http://file-service:4005/api/v1/internal/files/scan');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    expect(init.headers.Authorization).toBe(`Service ${'x'.repeat(32)}`);
    expect(JSON.parse(init.body)).toEqual({
      filename: 'capture.wav',
      mimeType: 'audio/wav',
      contentBase64: Buffer.from('bytes').toString('base64'),
    });
  });

  it('a 422 is a refusal, whatever its body says', async () => {
    fetchMock.mockResolvedValue(json({ message: 'rejected', reasons: ['av:Eicar'] }, 422));
    await expect(scan()).resolves.toBe(FileScanVerdict.REJECTED);
  });

  it('a 200 that says clean:false is a refusal, not a pass', async () => {
    fetchMock.mockResolvedValue(json({ clean: false }));
    await expect(scan()).resolves.toBe(FileScanVerdict.REJECTED);
  });

  it.each([
    ['503 (the scanner is down)', () => json({ errorCode: 'ANTIVIRUS_UNAVAILABLE' }, 503)],
    ['500', () => json({}, 500)],
    ['401 (a wrong service token)', () => json({}, 401)],
    ['404 (an older file-service with no such route)', () => json({}, 404)],
    ['a 200 with no body', () => new Response('', { status: 200 })],
    ['a 200 with a body that is not a verdict', () => json({ ok: true })],
    ['a 200 with clean as a string', () => json({ clean: 'true' })],
    ['a 200 with clean as 1', () => json({ clean: 1 })],
    ['a 302', () => new Response(null, { status: 302, headers: { location: 'http://evil/' } })],
  ])('%s is NO verdict, never a pass', async (_name, answer) => {
    fetchMock.mockResolvedValue(answer());
    await expect(scan()).resolves.toBe(FileScanVerdict.UNAVAILABLE);
  });

  it('413 (a body over the endpoint cap) is a permanent refusal, not a retryable no-verdict', async () => {
    fetchMock.mockResolvedValue(json({}, 413));
    await expect(scan()).resolves.toBe(FileScanVerdict.REJECTED);
  });

  it('a network error and a timeout are NO verdict', async () => {
    fetchMock.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.9:4005'));
    await expect(scan()).resolves.toBe(FileScanVerdict.UNAVAILABLE);
    fetchMock.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));
    await expect(scan()).resolves.toBe(FileScanVerdict.UNAVAILABLE);
  });

  it('logs a category only, and at most once in 30 s: no host, no address, no file-service reason', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.9:4005'));
    const client = new FileScanClient();
    await scan(client);
    await scan(client);
    await scan(client);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toMatch(/no verdict/u);
    expect(line).not.toMatch(/10\.0\.0\.9|ECONNREFUSED|file-service|capture\.wav/iu);
  });
});
