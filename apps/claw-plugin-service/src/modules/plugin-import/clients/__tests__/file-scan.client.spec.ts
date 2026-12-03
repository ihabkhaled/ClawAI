import { Logger } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { FileScanVerdict } from '../../../../common/enums/file-scan-verdict.enum';
import { FileScanClient } from '../file-scan.client';

const TOKEN = 'x'.repeat(40);
const INPUT = {
  filename: 'plugin-archive.zip',
  mimeType: 'application/zip',
  content: Buffer.from('PK-bytes'),
};

function answer(status: number, body: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(JSON.parse(body) as unknown),
    text: () => Promise.resolve(body),
  } as unknown as Response;
}

describe('FileScanClient', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      FILE_SERVICE_URL: 'https://file-service:4006',
      INTER_SERVICE_AUTH_TOKEN: TOKEN,
    } as ReturnType<typeof AppConfig.get>);
    vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the bytes to the internal scan route with the service token, no redirects and a bounded deadline', async () => {
    fetchMock.mockResolvedValue(answer(200, '{"clean":true}'));

    expect(await new FileScanClient().scan(INPUT)).toBe(FileScanVerdict.CLEAN);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://file-service:4006/api/v1/internal/files/scan');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Service ${TOKEN}`);
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body as string)).toEqual({
      filename: 'plugin-archive.zip',
      mimeType: 'application/zip',
      contentBase64: INPUT.content.toString('base64'),
    });
  });

  it.each([
    ['422 with a JSON body', 422, '{"errorCode":"FILE_SECURITY_CHECK_FAILED"}'],
    ['422 with an HTML body', 422, '<html>nope</html>'],
    ['422 with an empty body', 422, ''],
    ['413 too large to scan', 413, '{}'],
    ['200 clean:false', 200, '{"clean":false}'],
  ])('reads %s as a refusal of the file', async (_name, status, body) => {
    fetchMock.mockResolvedValue(answer(status, body));

    expect(await new FileScanClient().scan(INPUT)).toBe(FileScanVerdict.REJECTED);
  });

  it.each([
    ['503 outage', 503, '{"errorCode":"ANTIVIRUS_UNAVAILABLE"}'],
    ['500', 500, '{}'],
    ['401', 401, '{}'],
    ['404', 404, '{}'],
    ['400', 400, '{}'],
    ['200 with no verdict', 200, '{}'],
    ['200 with a string verdict', 200, '{"clean":"yes"}'],
    ['200 with null', 200, 'null'],
    ['200 with an array', 200, '[{"clean":true}]'],
    ['200 with an HTML body', 200, '<html>ok</html>'],
    ['200 with an empty body', 200, ''],
    ['204', 204, ''],
    ['201 clean:true', 201, '{"clean":true}'],
  ])('fails closed on %s', async (_name, status, body) => {
    fetchMock.mockResolvedValue(answer(status, body));

    expect(await new FileScanClient().scan(INPUT)).toBe(FileScanVerdict.UNAVAILABLE);
  });

  it('fails closed when file-service cannot be reached, without logging the file name or the error text', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.9:4006 plugin-archive.zip'));
    const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();

    expect(await new FileScanClient().scan(INPUT)).toBe(FileScanVerdict.UNAVAILABLE);
    const logged = warn.mock.calls.map((call) => String(call[0])).join(' ');
    expect(logged).not.toContain('plugin-archive.zip');
    expect(logged).not.toContain('10.0.0.9');
  });

  it('is quiet on success and on a refusal: no per-call log line and no parse error text', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockReturnValue();
    const error = vi.spyOn(Logger.prototype, 'error').mockReturnValue();
    const debug = vi.spyOn(Logger.prototype, 'debug').mockReturnValue();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
    fetchMock.mockResolvedValueOnce(answer(200, '{"clean":true}'));
    fetchMock.mockResolvedValueOnce(answer(422, '<html>Unexpected token < in JSON</html>'));

    await new FileScanClient().scan(INPUT);
    await new FileScanClient().scan(INPUT);

    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(debug).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses a configured address the outbound guard rejects, sending nothing', async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      FILE_SERVICE_URL: 'http://169.254.169.254',
      INTER_SERVICE_AUTH_TOKEN: TOKEN,
    } as ReturnType<typeof AppConfig.get>);

    expect(await new FileScanClient().scan(INPUT)).toBe(FileScanVerdict.UNAVAILABLE);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
