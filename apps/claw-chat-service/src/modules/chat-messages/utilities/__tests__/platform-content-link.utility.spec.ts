import { PlatformContentProvenance } from '../../../../common/enums/platform-content-provenance.enum';
import { PlatformContentStatus } from '../../../../common/enums/platform-content-status.enum';
import { formatMediaLinkBlock } from '../media-link-block.utility';
import { mediaLinkSiteName } from '../media-link.utility';
import {
  isPlatformContentCandidate,
  parsePlatformContentOutcome,
  platformContentLinkFrom,
} from '../platform-content-link.utility';

describe('platform content outcome', () => {
  it('reads research-service JSON defensively and clamps it', () => {
    const outcome = parsePlatformContentOutcome({
      status: 'ok',
      record: {
        platform: 'X',
        canonicalUrl: 'https://x.com/a/status/1',
        kind: 'post',
        caption: 'c'.repeat(50_000),
        comments: Array.from({ length: 30 }, () => ({ text: 't'.repeat(5_000) })),
        provenance: 'live',
        warnings: ['w'],
        transcript: [{ t: 65, text: 'hello' }, { text: 'no time' }, { t: 'bad', text: 'x' }, 7],
      },
    });

    expect(outcome?.status).toBe(PlatformContentStatus.OK);
    if (outcome?.status !== PlatformContentStatus.OK) {
      return;
    }
    expect(outcome.record.caption).toHaveLength(8_000);
    expect(outcome.record.comments).toHaveLength(20);
    expect(outcome.record.comments[0]?.text).toHaveLength(1_000);
    expect(outcome.record.transcript?.map((line) => line.t)).toEqual([65, undefined, undefined]);
    const block = formatMediaLinkBlock(
      [platformContentLinkFrom('https://x.com/a/status/1', outcome.record)],
      50_000,
      '',
    );
    expect(block).toContain('Transcript:\n[01:05] hello\nno time');
  });

  it.each([
    [null],
    [{ status: 'nope' }],
    [{ status: 'ok' }],
    [
      {
        status: 'ok',
        record: { platform: 'X', canonicalUrl: 'javascript:alert(1)', provenance: 'live' },
      },
    ],
    [
      {
        status: 'ok',
        record: { platform: 'X', canonicalUrl: 'https://x.com/a', provenance: 'fresh' },
      },
    ],
  ])('refuses %j', (raw) => {
    expect(parsePlatformContentOutcome(raw)).toBeNull();
  });

  it('keeps an unknown block reason as an unavailable page, never as its own text', () => {
    expect(
      parsePlatformContentOutcome({
        status: 'blocked',
        platform: 'X',
        reason: 'weird',
        message: 'm',
      }),
    ).toMatchObject({
      status: PlatformContentStatus.BLOCKED,
      reason: 'unavailable',
    });
    expect(PlatformContentProvenance.LIVE).toBe('live');
  });

  it('sends only plain public web addresses', () => {
    expect(isPlatformContentCandidate('https://www.reddit.com/r/a/comments/1')).toBe(true);
    expect(isPlatformContentCandidate('ftp://example.com/a')).toBe(false);
    expect(isPlatformContentCandidate('https://10.0.0.1/a')).toBe(false);
    expect(isPlatformContentCandidate('https://[::1]/a')).toBe(false);
    expect(isPlatformContentCandidate('https://intranet/a')).toBe(false);
    expect(isPlatformContentCandidate('https://host.internal/a')).toBe(false);
  });

  it('names a platform by its site when no address is known', () => {
    expect(mediaLinkSiteName('X')).toBe('x.com');
    expect(mediaLinkSiteName('YouTube')).toBe('youtube.com');
    expect(mediaLinkSiteName('Unheard Of')).toBe('');
  });
});
