import { Logger } from '@nestjs/common';
import { type Mock, vi } from 'vitest';
import { resetInternalHostAllowlist } from '@claw/shared-utilities';

import { AppConfig, type AppConfigType } from '../../../app/config/app.config';
import { FileScanVerdict } from '../../enums/file-scan-verdict.enum';
import { scanBytesInternal } from '../file-scan-client.utility';

const FILE_SERVICE_URL = 'http://file-service:4006';
const TOKEN = 'inter-service-secret';
const INPUT = {
  filename: 'report.pdf',
  mimeType: 'application/pdf',
  content: Buffer.from('%PDF-1'),
};

function answer(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => (body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(body)),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

describe('scanBytesInternal', () => {
  let fetchMock: Mock;

  beforeEach(() => {
    vi.stubEnv('ACTIONS_RESULTS_ENDPOINT', 'https://x.example');
    resetInternalHostAllowlist();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      FILE_SERVICE_URL,
      INTER_SERVICE_AUTH_TOKEN: TOKEN,
    } as AppConfigType);
    vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetInternalHostAllowlist();
  });

  it('posts the bytes to the internal scan route with the service token and reads clean:true as CLEAN', async () => {
    fetchMock.mockResolvedValue(answer(200, { clean: true }));

    expect(await scanBytesInternal(INPUT)).toBe(FileScanVerdict.CLEAN);

    const [target, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(target).toBe(`${FILE_SERVICE_URL}/api/v1/internal/files/scan`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Service ${TOKEN}`);
    expect(init.redirect).toBe('error');
    expect(JSON.parse(init.body as string)).toEqual({
      filename: 'report.pdf',
      mimeType: 'application/pdf',
      contentBase64: INPUT.content.toString('base64'),
    });
  });

  it.each([
    [422, { errorCode: 'FILE_SECURITY_CHECK_FAILED' }],
    [413, { errorCode: 'SCAN_PAYLOAD_TOO_LARGE' }],
    [200, { clean: false }],
  ])('reads status %s with body %j as REJECTED', async (status, body) => {
    fetchMock.mockResolvedValue(answer(status, body));

    expect(await scanBytesInternal(INPUT)).toBe(FileScanVerdict.REJECTED);
  });

  it.each([
    [503, { errorCode: 'ANTIVIRUS_UNAVAILABLE' }],
    [500, {}],
    [401, {}],
    [404, {}],
    [400, {}],
    [200, {}],
    [200, { clean: 'yes' }],
    [200, null],
    [200, undefined],
  ])('fails closed on status %s with body %j', async (status, body) => {
    fetchMock.mockResolvedValue(answer(status, body));

    expect(await scanBytesInternal(INPUT)).toBe(FileScanVerdict.UNAVAILABLE);
  });

  it('fails closed when file-service cannot be reached, without logging the file name or the error text', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.9:4006 report.pdf'));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();

    expect(await scanBytesInternal(INPUT)).toBe(FileScanVerdict.UNAVAILABLE);
    const logged = warn.mock.calls.map((call) => String(call[0])).join(' ');
    expect(logged).not.toContain('report.pdf');
    expect(logged).not.toContain('10.0.0.9');
  });

  it('fails closed when the configured address is refused by the outbound guard (nothing is sent)', async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      FILE_SERVICE_URL: 'http://169.254.169.254',
      INTER_SERVICE_AUTH_TOKEN: TOKEN,
    } as AppConfigType);

    expect(await scanBytesInternal(INPUT)).toBe(FileScanVerdict.UNAVAILABLE);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
