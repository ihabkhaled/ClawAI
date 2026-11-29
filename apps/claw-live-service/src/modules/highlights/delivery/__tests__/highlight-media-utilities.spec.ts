import { createHmac } from 'node:crypto';

import { HighlightMediaDisposition, HighlightRenditionAspect } from '@claw/shared-types';
import { contentDispositionHeader, ContentDispositionType } from '@claw/shared-utilities';

import { signCloseToken } from '../../../sessions/utilities/live-close-token.utility';
import { HighlightRangeKind } from '../enums/highlight-range-kind.enum';
import {
  highlightMediaLogSafe,
  highlightMediaSafeRequestLog,
} from '../utilities/highlight-media-log.utility';
import { highlightMediaFileName } from '../utilities/highlight-media-name.utility';
import { resolveHighlightRange } from '../utilities/highlight-media-range.utility';
import {
  signHighlightMediaToken,
  verifyHighlightMediaToken,
} from '../utilities/highlight-media-token.utility';

const SECRET = 'unit-test-signing-value-0123456789-abcdef';
const CLAIMS = {
  userId: 'alice',
  clipId: 'clip1',
  assetId: 'asset1',
  disposition: HighlightMediaDisposition.INLINE,
  expiresAtMs: 2_000_000,
};

function budget(run: () => void, milliseconds = 500): void {
  const started = performance.now();
  run();
  expect(performance.now() - started).toBeLessThan(milliseconds);
}

describe('media tokens', () => {
  const token = signHighlightMediaToken(SECRET, CLAIMS);

  it('returns the claims of a genuine token until it expires', () => {
    expect(verifyHighlightMediaToken(SECRET, token, 1_999_999)).toEqual(CLAIMS);
    expect(verifyHighlightMediaToken(SECRET, token, 2_000_000)).toBeNull();
  });

  it('refuses another secret, a changed payload and a changed signature', () => {
    const [payload = '', signature = ''] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ u: 'bob', c: 'clip1', a: 'asset1', d: 'INLINE', e: 2_000_000 }),
    ).toString('base64url');
    const other = 'another-signing-value-0123456789-abcdefgh';
    expect(verifyHighlightMediaToken(other, token, 0)).toBeNull();
    expect(verifyHighlightMediaToken(SECRET, `${forged}.${signature}`, 0)).toBeNull();
    expect(verifyHighlightMediaToken(SECRET, `${payload}.${signature.slice(2)}`, 0)).toBeNull();
    expect(verifyHighlightMediaToken(SECRET, `${payload}.`, 0)).toBeNull();
    expect(verifyHighlightMediaToken(SECRET, `${token}.extra`, 0)).toBeNull();
    expect(verifyHighlightMediaToken(SECRET, payload, 0)).toBeNull();
    expect(verifyHighlightMediaToken(SECRET, '', 0)).toBeNull();
  });

  it('shares no signature with another use of the same secret', () => {
    const close = signCloseToken(SECRET, {
      sessionId: 's',
      userId: 'alice',
      expiresAt: 2_000_000,
    });
    expect(verifyHighlightMediaToken(SECRET, close, 0)).toBeNull();
    // Signed with the raw secret instead of the derived key.
    const payload = token.split('.')[0] ?? '';
    const raw = createHmac('sha256', SECRET).update(payload).digest('base64url');
    expect(verifyHighlightMediaToken(SECRET, `${payload}.${raw}`, 0)).toBeNull();
  });

  it('refuses an oversized token before any work', () => {
    budget(() => {
      expect(verifyHighlightMediaToken(SECRET, '.'.repeat(5_000_000), 0)).toBeNull();
      expect(verifyHighlightMediaToken(SECRET, 'a'.repeat(5_000_000), 0)).toBeNull();
    });
  });
});

describe('byte ranges', () => {
  const full = { kind: HighlightRangeKind.FULL };
  const none = { kind: HighlightRangeKind.UNSATISFIABLE };
  const part = (start: number, end: number) => ({ kind: HighlightRangeKind.PARTIAL, start, end });

  it.each([
    [undefined, full],
    ['bytes=0-', part(0, 99)],
    ['bytes=10-19', part(10, 19)],
    ['bytes=90-500', part(90, 99)],
    ['bytes=-10', part(90, 99)],
    ['bytes=-500', part(0, 99)],
    ['bytes=-0', none],
    ['bytes=100-', none],
    ['bytes=-', full],
    ['bytes=20-10', full],
    ['bytes=0-1,5-6', full],
    ['items=0-1', full],
    ['bytes=a-b', full],
    [`bytes=${'9'.repeat(50)}-`, full],
  ])('reads %j', (header, expected) => {
    expect(resolveHighlightRange(header, 100)).toEqual(expected);
  });

  it('has nothing to give from an empty file', () => {
    expect(resolveHighlightRange('bytes=0-', 0)).toEqual(none);
    expect(resolveHighlightRange('bytes=-5', 0)).toEqual(none);
  });

  it('stays inside its time budget', () => {
    budget(() => {
      resolveHighlightRange(`bytes=${'1'.repeat(5_000_000)}`, 100);
      resolveHighlightRange(`bytes=${'-'.repeat(5_000_000)}`, 100);
    });
  });
});

describe('download names', () => {
  const name = (title: string): string =>
    highlightMediaFileName({
      title,
      rank: 2,
      aspect: HighlightRenditionAspect.PORTRAIT,
      kind: 'CLIP_VIDEO',
    });

  it('uses the title, in any language', () => {
    expect(name('Insane clutch')).toBe('Insane clutch-portrait.mp4');
    expect(name('لقطة رائعة')).toBe('لقطة رائعة-portrait.mp4');
  });

  it('falls back to the clip number', () => {
    expect(name('')).toBe('clip-3-portrait.mp4');
    expect(name(' ... ')).toBe('clip-3-portrait.mp4');
  });

  it.each([
    '../../etc/passwd',
    'a\r\nSet-Cookie: x=1',
    'quote" ; filename="evil.exe',
    'right\u202Eto left',
    '\uD800 lone surrogate',
    `${'x'.repeat(79)}🔥🔥`,
    'C:\\windows\\system32',
  ])('keeps %j out of the header and the file system', (title) => {
    const result = name(title);
    expect(result).not.toMatch(/[\\/:*?"<>|\r\n\u202E]/u);
    expect(result.startsWith('.')).toBe(false);
    const header = contentDispositionHeader(ContentDispositionType.ATTACHMENT, result);
    expect(header).not.toMatch(/[\r\n]/u);
    // One quoted value only: nothing of the title can end it and add a parameter.
    expect(header.split('"')).toHaveLength(3);
  });

  it('stays inside its time budget', () => {
    budget(() => {
      name('.'.repeat(5_000_000));
      name(' .'.repeat(2_000_000));
    });
  });
});

describe('logs', () => {
  const token = signHighlightMediaToken(SECRET, CLAIMS);

  it('never keeps a token from a URL, a referrer or route parameters', () => {
    const logged = highlightMediaSafeRequestLog({
      id: 1,
      method: 'GET',
      url: `/api/v1/highlights/media/${token}?x=1`,
      params: { token },
      headers: {
        referer: `https://claw.local/api/v1/highlights/media/${token}`,
        range: 'bytes=0-',
      },
    });
    expect(JSON.stringify(logged)).not.toContain(token);
    expect(logged).toMatchObject({
      url: '/api/v1/highlights/media/[REDACTED]?x=1',
      headers: { range: 'bytes=0-' },
    });
  });

  it('leaves other requests as they are', () => {
    const request = { url: '/api/v1/live/sessions/abc', params: { id: 'abc' }, headers: {} };
    expect(highlightMediaSafeRequestLog(request)).toEqual(request);
  });

  it('stays inside its time budget', () => {
    budget(() => {
      highlightMediaLogSafe('/highlights/media/'.repeat(200_000));
      highlightMediaLogSafe('/'.repeat(2_000_000));
    });
  });
});
