import { HttpStatus } from '@nestjs/common';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkFileFormat, LinkFileResultCode, Permission } from '@claw/shared-types';

import { downloadLink } from '../../../../common/utilities/link-download.utility';
import { FileSecurityRefusalException } from '../../../../common/errors/file-security-refusal.exception';
import { fileSettingsRegistry } from '../../../tunable-settings/settings/file.settings';
import { fileSlots } from '../../__tests__/support/file-slots.helper';
import { LinkFileService } from '../link-file.service';

// The socket layer is covered by link-file.utility.spec; here it hands over chosen bytes.
vi.mock('../../../../common/utilities/link-download.utility', () => ({ downloadLink: vi.fn() }));

const URL_OF_HERO = 'https://claw-ai.co/_next/image?url=%2Fclaw-hero.png&w=640&q=75';
const PAGE_HTML = `<!doctype html><html><head><title>Solar power</title></head><body>
<nav>Home | Login</nav><article><h1>Solar power</h1>
<p>${'Solar panels turn sunlight into electricity for homes and factories. '.repeat(8)}</p>
</article><script>alert(1)</script></body></html>`;

function png(): Promise<Buffer> {
  return sharp({ create: { width: 4, height: 3, channels: 4, background: '#ff000080' } })
    .png()
    .toBuffer();
}

function setup() {
  const order: string[] = [];
  const stored: Array<{ filename: string; mimeType: string; bytes: Buffer }> = [];
  const files = {
    scanBeforeUse: vi.fn(async () => {
      order.push('scan');
    }),
    createInternalFile: vi.fn(
      async (body: { filename: string; mimeType: string; contentBase64: string }) => {
        order.push('store');
        const bytes = Buffer.from(body.contentBase64, 'base64');
        stored.push({ filename: body.filename, mimeType: body.mimeType, bytes });
        return { id: 'out-1', ...body, sizeBytes: bytes.length };
      },
    ),
    readOwnedFile: vi.fn(),
  };
  const settings = { get: (definition: { default: unknown }) => definition.default };
  const entitlements = {
    getEntitlements: vi.fn(async () => ({ isAdmin: false, permissions: [Permission.FILES_USE] })),
  };
  const service = new LinkFileService(
    files as never,
    settings as never,
    entitlements as never,
    fileSlots(entitlements),
  );
  return { service, files, stored, order };
}

function serve(buffer: Buffer, contentType: string, dispositionName = '', finalUrl = URL_OF_HERO) {
  vi.mocked(downloadLink).mockResolvedValue({
    ok: true,
    buffer,
    contentType,
    finalUrl,
    dispositionName,
  });
}

const link = (format: LinkFileFormat) => ({ userId: 'u1', url: URL_OF_HERO, format });

describe('LinkFileService: the real bytes in the asked format', () => {
  beforeEach(() => vi.mocked(downloadLink).mockReset());

  it('hands the png over byte for byte, scanned before it is stored', async () => {
    const { service, stored, order } = setup();
    const source = await png();
    serve(source, 'image/png', 'claw-hero.png');

    const result = await service.deliver(link(LinkFileFormat.PNG));

    expect(result.code).toBe(LinkFileResultCode.DELIVERED);
    expect(result.output).toMatchObject({ filename: 'claw-hero.png', mimeType: 'image/png' });
    expect(stored[0]?.bytes.equals(source)).toBe(true);
    expect(order).toEqual(['scan', 'store']);
  });

  it.each([
    [LinkFileFormat.JPG, 'jpeg', 'claw-hero.jpg'],
    [LinkFileFormat.WEBP, 'webp', 'claw-hero.webp'],
  ])('converts to %s for real', async (format, decoded, filename) => {
    const { service, stored } = setup();
    serve(await png(), 'image/png', 'claw-hero.png');

    const result = await service.deliver(link(format));

    expect(result.output?.filename).toBe(filename);
    const meta = await sharp(stored[0]?.bytes).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual([decoded, 4, 3]);
  });

  it('saves a web page as markdown from its own words', async () => {
    const { service, stored } = setup();
    serve(Buffer.from(PAGE_HTML), 'text/html', '', 'https://example.com/solar');

    const result = await service.deliver(link(LinkFileFormat.MD));

    const text = stored[0]?.bytes.toString('utf8') ?? '';
    expect(result.output?.filename).toBe('solar.md');
    expect(text).toContain('Solar panels turn sunlight');
    expect(text).not.toContain('alert(1)');
    expect(text).not.toContain('Login');
  });

  it('returns the page text for the renderer, and stores nothing', async () => {
    const { service, stored } = setup();
    serve(Buffer.from(PAGE_HTML), 'text/html');

    const result = await service.deliver(link(LinkFileFormat.PDF));

    expect(result.code).toBe(LinkFileResultCode.RENDER_NEEDED);
    expect(result.render?.markdown).toContain('# Solar power');
    expect(result.render?.markdown).toContain('Solar panels turn sunlight');
    expect(stored).toEqual([]);
  });

  it('packs a real zip', async () => {
    const { service, stored } = setup();
    serve(Buffer.from('a,b\n1,2\n'), 'text/csv', 'data.csv');

    const result = await service.deliver(link(LinkFileFormat.ZIP));

    expect(result.output?.filename).toBe('data.zip');
    expect(stored[0]?.bytes.subarray(0, 2).toString()).toBe('PK');
  });

  it('marks what came from a link, and passes on the origin of a stored file', async () => {
    const { service, files } = setup();
    serve(await png(), 'image/png', 'claw-hero.png');
    await service.deliver(link(LinkFileFormat.JPG));

    const provenance = { origin: 'platform', platform: 'youtube' };
    files.readOwnedFile.mockResolvedValueOnce({
      filename: 'me.png',
      mimeType: 'image/png',
      buffer: await png(),
      provenance,
    });
    await service.deliver({ userId: 'u1', fileId: 'f1', format: LinkFileFormat.JPG });

    const kept = files.createInternalFile.mock.calls.map(
      ([body]) => (body as { provenance?: unknown }).provenance,
    );
    expect(kept).toEqual([
      { origin: 'link', sourceHash: expect.stringMatching(/^[0-9a-f]{64}$/u) },
      provenance,
    ]);
  });

  it('converts a stored file of the user, and names a missing one', async () => {
    const { service, files } = setup();
    files.readOwnedFile.mockResolvedValueOnce({
      filename: 'me.png',
      mimeType: 'image/png',
      buffer: await png(),
    });
    const ok = await service.deliver({ userId: 'u1', fileId: 'f1', format: LinkFileFormat.JPG });
    expect(ok.output?.filename).toBe('me.jpg');

    files.readOwnedFile.mockResolvedValueOnce(null);
    const missing = await service.deliver({
      userId: 'u2',
      fileId: 'f1',
      format: LinkFileFormat.JPG,
    });
    expect(missing.code).toBe(LinkFileResultCode.FILE_NOT_FOUND);
    expect(downloadLink).not.toHaveBeenCalled();
  });

  it('takes the size cap and timeout from the registry settings', async () => {
    const { service } = setup();
    serve(await png(), 'image/png');
    await service.deliver(link(LinkFileFormat.PNG));
    expect(downloadLink).toHaveBeenCalledWith(URL_OF_HERO, {
      maxBytes: fileSettingsRegistry.settings.linkMaxDownloadMb.default * 1024 * 1024,
      timeoutMs: fileSettingsRegistry.settings.linkDownloadTimeoutMs.default,
    });
  });
});

describe('LinkFileService: nothing is stored when it cannot be done', () => {
  beforeEach(() => vi.mocked(downloadLink).mockReset());

  it.each([
    ['refused by the scan', 'FILE_SECURITY_CHECK_FAILED', LinkFileResultCode.REFUSED],
    ['scanner down', 'ANTIVIRUS_UNAVAILABLE', LinkFileResultCode.SCANNER_UNAVAILABLE],
  ])('%s', async (_label, errorCode, expected) => {
    const { service, files, stored } = setup();
    serve(await png(), 'image/png');
    files.scanBeforeUse.mockRejectedValue(
      new FileSecurityRefusalException('no', errorCode, HttpStatus.UNPROCESSABLE_ENTITY, []),
    );

    const result = await service.deliver(link(LinkFileFormat.JPG));

    expect(result.code).toBe(expected);
    expect(stored).toEqual([]);
  });

  it.each([
    [LinkFileResultCode.TOO_LARGE],
    [LinkFileResultCode.UNREACHABLE],
    [LinkFileResultCode.TIMED_OUT],
    [LinkFileResultCode.BLOCKED_ADDRESS],
    [LinkFileResultCode.EMPTY],
  ])('passes on %s from the download', async (code) => {
    const { service, stored } = setup();
    vi.mocked(downloadLink).mockResolvedValue({ ok: false, code });
    expect((await service.deliver(link(LinkFileFormat.PNG))).code).toBe(code);
    expect(stored).toEqual([]);
  });

  it('a page asked for as an image is the wrong content, not a junk file', async () => {
    const { service, stored } = setup();
    serve(Buffer.from(PAGE_HTML), 'image/png');

    const result = await service.deliver(link(LinkFileFormat.PNG));

    expect(result).toMatchObject({
      code: LinkFileResultCode.UNSUPPORTED_CONVERSION,
      sourceMimeType: 'text/html',
    });
    expect(stored).toEqual([]);
  });

  it('a broken image is unreadable', async () => {
    const { service, stored } = setup();
    serve(Buffer.from('not a png at all'), 'image/png');
    expect((await service.deliver(link(LinkFileFormat.JPG))).code).toBe(
      LinkFileResultCode.UNREADABLE,
    );
    expect(stored).toEqual([]);
  });

  it('a page with no words is unreadable, not an empty file', async () => {
    const { service, stored } = setup();
    serve(
      Buffer.from('<!doctype html><html><body><script>x()</script></body></html>'),
      'text/html',
    );
    expect((await service.deliver(link(LinkFileFormat.TXT))).code).toBe(
      LinkFileResultCode.UNREADABLE,
    );
    expect(stored).toEqual([]);
  });
});
