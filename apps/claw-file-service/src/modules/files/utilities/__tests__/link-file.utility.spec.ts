import sharp from 'sharp';
import { convertImage, imageSize } from '../../../../common/utilities/image-normalization.utility';
import { describe, expect, it } from 'vitest';
import { LinkFileFormat, LinkFileResultCode } from '@claw/shared-types';

import { LinkFileStep } from '../../../../common/enums/link-file-step.enum';
import { downloadLink } from '../../../../common/utilities/link-download.utility';
import { deliverFileSchema } from '../../dto/deliver-file.dto';
import {
  imageTarget,
  linkBaseName,
  linkFileName,
  nameWithMime,
  planLinkFile,
  sourceMimeType,
} from '../link-file.utility';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

describe('planLinkFile: what each source can honestly become', () => {
  it.each([
    ['image/png', LinkFileFormat.PNG, LinkFileStep.KEEP],
    ['image/png', LinkFileFormat.ORIGINAL, LinkFileStep.KEEP],
    ['image/png', LinkFileFormat.JPG, LinkFileStep.IMAGE],
    ['image/webp', LinkFileFormat.PNG, LinkFileStep.IMAGE],
    ['image/svg+xml', LinkFileFormat.PNG, LinkFileStep.IMAGE],
    ['image/jpeg', LinkFileFormat.WEBP, LinkFileStep.IMAGE],
    ['image/png', LinkFileFormat.ZIP, LinkFileStep.ZIP],
    ['image/png', LinkFileFormat.PDF, LinkFileStep.NONE],
    ['image/png', LinkFileFormat.TXT, LinkFileStep.NONE],
    ['text/html', LinkFileFormat.HTML, LinkFileStep.KEEP],
    ['text/html', LinkFileFormat.MD, LinkFileStep.TEXT],
    ['text/html', LinkFileFormat.TXT, LinkFileStep.TEXT],
    ['text/html', LinkFileFormat.PDF, LinkFileStep.RENDER],
    ['text/html', LinkFileFormat.DOCX, LinkFileStep.RENDER],
    ['text/html', LinkFileFormat.PNG, LinkFileStep.NONE],
    ['text/html', LinkFileFormat.XLSX, LinkFileStep.NONE],
    ['application/pdf', LinkFileFormat.PDF, LinkFileStep.KEEP],
    ['application/pdf', LinkFileFormat.TXT, LinkFileStep.TEXT],
    ['application/pdf', LinkFileFormat.DOCX, LinkFileStep.RENDER],
    ['application/pdf', LinkFileFormat.PNG, LinkFileStep.NONE],
    [DOCX, LinkFileFormat.DOCX, LinkFileStep.KEEP],
    [DOCX, LinkFileFormat.PDF, LinkFileStep.RENDER],
    [DOCX, LinkFileFormat.MD, LinkFileStep.TEXT],
    [XLSX, LinkFileFormat.PDF, LinkFileStep.RENDER],
    [XLSX, LinkFileFormat.PPTX, LinkFileStep.NONE],
    ['text/csv', LinkFileFormat.XLSX, LinkFileStep.RENDER],
    ['text/csv', LinkFileFormat.PDF, LinkFileStep.RENDER],
    ['application/json', LinkFileFormat.TXT, LinkFileStep.TEXT],
    ['text/plain', LinkFileFormat.PDF, LinkFileStep.RENDER],
    ['audio/mpeg', LinkFileFormat.ORIGINAL, LinkFileStep.KEEP],
    ['audio/mpeg', LinkFileFormat.TXT, LinkFileStep.NONE],
    ['video/mp4', LinkFileFormat.PNG, LinkFileStep.NONE],
    ['application/octet-stream', LinkFileFormat.PDF, LinkFileStep.NONE],
    ['application/zip', LinkFileFormat.ZIP, LinkFileStep.KEEP],
  ])('%s to %s is %s', (mime, format, step) => {
    expect(planLinkFile(mime, format)).toBe(step);
  });
});

describe('sourceMimeType: the bytes decide, not the server', () => {
  it.each([
    ['a png served as html', 'x', 'image/png', 'text/html', 'image/png'],
    ['a page served as a png', '<!DOCTYPE html><p>', null, 'image/png', 'text/html'],
    ['a page after a comment', '<!-- a --> <html>', null, '', 'text/html'],
    ['plain csv', 'a,b', null, 'text/csv', 'text/csv'],
    [
      'an svg file-type calls xml',
      '<?xml?><svg/>',
      'application/xml',
      'image/svg+xml',
      'image/svg+xml',
    ],
    ['nothing known', 'zzz', null, '', 'application/octet-stream'],
    [
      'junk claiming png keeps the claim for the magic check',
      'junk',
      null,
      'image/png',
      'image/png',
    ],
  ])('%s', (_label, body, detected, declared, expected) => {
    expect(sourceMimeType(Buffer.from(body), detected, declared)).toBe(expected);
  });
});

describe('file names', () => {
  it.each([
    ['', 'https://a.com/x/claw-hero.png?w=1', 'claw-hero'],
    ['report final.PDF', 'https://a.com/y', 'report final'],
    ['', 'https://a.com/_next/image?url=%2Fa.png', 'image'],
    ['', 'https://a.com/', 'download'],
    ['', 'https://a.com/%D9%85%D9%84%D9%81.pdf', 'ملف'],
    ['../../etc/passwd', 'https://a.com/', 'etc passwd'],
  ])('%s from %s is %s', (disposition, url, expected) => {
    expect(linkBaseName(disposition, url)).toBe(expected);
  });

  it.each([
    ['hero', 'image/png', 'hero.png'],
    ['hero.png', 'image/jpeg', 'hero.jpg'],
    ['notes.html', 'text/markdown', 'notes.md'],
    ['blob', 'application/octet-stream', 'blob'],
  ])('%s as %s is %s', (name, mime, expected) => {
    expect(nameWithMime(name, mime)).toBe(expected);
  });
});

describe('linkFileName keeps an extension the blocklist must see', () => {
  it.each([
    ['', 'https://a.com/tool.exe', 'application/octet-stream', 'tool.exe'],
    ['run.bat', 'https://a.com/x', 'application/octet-stream', 'run.bat'],
    ['', 'https://a.com/blob', 'application/octet-stream', 'blob'],
    ['', 'https://a.com/pic.php', 'image/png', 'pic.png'],
  ])('%s %s %s', (disposition, url, mime, expected) => {
    expect(linkFileName(disposition, url, mime)).toBe(expected);
  });
});

describe('deliverFileSchema', () => {
  const base = { userId: 'u', format: 'png' };
  it.each([
    ['a link', { ...base, url: 'https://a.com/x' }, true],
    ['a file', { ...base, fileId: 'f' }, true],
    ['neither', base, false],
    ['both', { ...base, url: 'https://a.com', fileId: 'f' }, false],
    ['an unknown format', { ...base, format: 'mp3', fileId: 'f' }, false],
    ['not a url', { ...base, url: 'nope' }, false],
  ])('%s', (_label, body, valid) => {
    expect(deliverFileSchema.safeParse(body).success).toBe(valid);
  });
});

// The real pinned egress: each of these is refused before any connection is made.
describe('downloadLink refuses private and non-web destinations', () => {
  const to = (address: string) => async (): Promise<readonly string[]> => [address];

  it.each([
    ['loopback', 'http://127.0.0.1/x', undefined],
    ['loopback v6', 'http://[::1]/x', undefined],
    ['localhost by name', 'http://localhost/x', undefined],
    ['private 10/8', 'http://10.0.0.5/x', undefined],
    ['private 192.168', 'http://192.168.1.1/x', undefined],
    ['private 172.16', 'http://172.16.4.2/x', undefined],
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data', undefined],
    ['decimal loopback', 'http://2130706433/x', undefined],
    ['a public name resolving private', 'http://evil.example.com/x', to('10.1.1.1')],
    ['a public name resolving to metadata', 'http://evil.example.com/x', to('169.254.169.254')],
    ['a mapped v4 in v6', 'http://evil.example.com/x', to('::ffff:127.0.0.1')],
  ])('%s', async (_label, url, resolve) => {
    const result = await downloadLink(url, {
      maxBytes: 10,
      timeoutMs: 2_000,
      ...(resolve === undefined ? {} : { resolve }),
    });
    expect(result).toEqual({ ok: false, code: LinkFileResultCode.BLOCKED_ADDRESS });
  });

  it.each([
    ['ftp', 'ftp://example.com/x'],
    ['file', 'file:///etc/passwd'],
    ['credentials in the link', 'http://user:pw@example.com/x'],
    ['not a link', 'nonsense'],
  ])('%s', async (_label, url) => {
    const result = await downloadLink(url, { maxBytes: 10, timeoutMs: 2_000 });
    expect(result).toEqual({ ok: false, code: LinkFileResultCode.INVALID_LINK });
  });

  it('a name that does not resolve is unreachable', async () => {
    const result = await downloadLink('http://no.example.com/x', {
      maxBytes: 10,
      timeoutMs: 2_000,
      resolve: async () => [],
    });
    expect(result).toEqual({ ok: false, code: LinkFileResultCode.UNREACHABLE });
  });
});

describe('a smaller or resized copy', () => {
  it.each([
    ['image/png', LinkFileFormat.ORIGINAL, LinkFileStep.IMAGE],
    ['image/heic', LinkFileFormat.JPG, LinkFileStep.IMAGE],
    ['image/png', LinkFileFormat.PDF, LinkFileStep.NONE],
    ['application/pdf', LinkFileFormat.ORIGINAL, LinkFileStep.NONE],
    ['text/html', LinkFileFormat.ORIGINAL, LinkFileStep.NONE],
  ])('%s as %s', (mimeType, format, step) => {
    expect(planLinkFile(mimeType, format, true)).toBe(step);
  });

  it.each([
    [LinkFileFormat.ORIGINAL, 'image/jpeg', 'jpg'],
    [LinkFileFormat.ORIGINAL, 'image/webp', 'webp'],
    [LinkFileFormat.ORIGINAL, 'image/gif', 'png'],
    [LinkFileFormat.JPG, 'image/png', 'jpg'],
    [LinkFileFormat.PNG, 'image/jpeg', 'png'],
  ])('%s from %s is written as %s', (format, mimeType, written) => {
    expect(imageTarget(format, mimeType).format).toBe(written);
  });

  it.each([
    [{ scalePercent: 50 }, 200, 100],
    [{ width: 100 }, 100, 50],
    [{ width: 800, height: 100 }, 200, 100],
  ])('resizes real pixels: %j', async (size, width, height) => {
    const source = await sharp({
      create: { width: 400, height: 200, channels: 3, background: '#336699' },
    })
      .png()
      .toBuffer();

    const limits = { maxSidePx: 10_000, maxPixels: 40_000_000, timeoutSeconds: 30 };
    const resized = await convertImage(source, 'image/png', 'png', limits, size);

    await expect(imageSize(resized)).resolves.toEqual({
      width,
      height,
    });
  });
});
