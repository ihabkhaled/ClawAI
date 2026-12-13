import { HighlightSourceFetchError } from '../errors/highlight-source-fetch.error';
import {
  highlightSourceFetchExtensionOf,
  isHighlightSourceFetchLinkAllowed,
  parseHighlightSourceFetchCreditLeft,
  parseHighlightSourceFetchFacts,
  parseHighlightSourceFetchLink,
  parseHighlightSourceFetchPlan,
  pickHighlightSourceFetchFormat,
} from '../utilities/highlight-source-fetch-answer.utility';
import {
  highlightSourceFetchFormat,
  highlightSourceFetchQualityInForce,
  highlightSourceFetchStepDown,
  highlightSourceFetchVideoIdOf,
  highlightSourceFetchWatchUrl,
} from '../utilities/highlight-source-fetch-quality.utility';
import {
  factsItem,
  LINK_URL,
  linkItem,
  VIDEO_ID,
  WATCH_URL,
} from './support/highlight-source-fetch-fixtures';

const noResult = (run: () => unknown) =>
  expect(run).toThrow(expect.objectContaining({ failure: 'NO_RESULT' }));

describe('highlightSourceFetchQualityInForce', () => {
  it('is the configured quality when the policy allows it', () => {
    expect(highlightSourceFetchQualityInForce(720, 1080)).toBe(720);
    expect(highlightSourceFetchQualityInForce(1080, 1080)).toBe(1080);
  });

  it('is capped by the policy height, to the highest offered quality at or below it', () => {
    expect(highlightSourceFetchQualityInForce(1080, 720)).toBe(720);
    expect(highlightSourceFetchQualityInForce(1080, 600)).toBe(480);
    expect(highlightSourceFetchQualityInForce(480, 2160)).toBe(480);
  });

  it('is null when the policy height is below the lowest offered quality, or not a number', () => {
    expect(highlightSourceFetchQualityInForce(720, 359)).toBeNull();
    expect(highlightSourceFetchQualityInForce(720, 0)).toBeNull();
    expect(highlightSourceFetchQualityInForce(720, Number.NaN)).toBeNull();
    expect(highlightSourceFetchQualityInForce(360, 360)).toBe(360);
  });
});

describe('highlightSourceFetchFormat and step down', () => {
  it('names the vendor format', () => {
    expect(highlightSourceFetchFormat(720)).toBe('720p');
    expect(highlightSourceFetchFormat(360)).toBe('360p');
  });

  it('steps down one offered quality at a time and ends at null', () => {
    expect(highlightSourceFetchStepDown(1080)).toBe(720);
    expect(highlightSourceFetchStepDown(720)).toBe(480);
    expect(highlightSourceFetchStepDown(480)).toBe(360);
    expect(highlightSourceFetchStepDown(360)).toBeNull();
  });
});

describe('the video id and the vendor address', () => {
  it('reads the id of a watch address and refuses anything else', () => {
    expect(highlightSourceFetchVideoIdOf(WATCH_URL)).toBe(VIDEO_ID);
    expect(highlightSourceFetchVideoIdOf('https://youtu.be/jNQXAC9IVRw')).toBe(VIDEO_ID);
    expect(highlightSourceFetchVideoIdOf('https://vimeo.com/76979871')).toBeNull();
    expect(highlightSourceFetchVideoIdOf('not a url')).toBeNull();
  });

  it('builds the address from the id only', () => {
    expect(highlightSourceFetchWatchUrl(VIDEO_ID)).toBe(WATCH_URL);
  });
});

describe('pickHighlightSourceFetchFormat', () => {
  const formats = [
    { width: 640, height: 360, bytes: 1 },
    { width: 1920, height: 1080, bytes: 3 },
    { width: 1280, height: 720, bytes: 2 },
  ];

  it('is the tallest format not above the limit', () => {
    expect(pickHighlightSourceFetchFormat(formats, 720)).toEqual(formats[2]);
    expect(pickHighlightSourceFetchFormat(formats, 4000)).toEqual(formats[1]);
  });

  it('is null when every format is taller or none is listed', () => {
    expect(pickHighlightSourceFetchFormat(formats, 200)).toBeNull();
    expect(pickHighlightSourceFetchFormat([], 720)).toBeNull();
  });
});

describe('parseHighlightSourceFetchFacts', () => {
  it('turns seconds into milliseconds and takes the size of the tallest format in range', () => {
    expect(parseHighlightSourceFetchFacts(factsItem(), 720)).toEqual({
      videoId: VIDEO_ID,
      title: 'Me at the zoo',
      durationMs: 19_000,
      isLive: false,
      isPrivate: false,
      width: 1280,
      height: 720,
      reportedBytes: 5_000_000,
    });
  });

  it('leaves the size empty when no format is listed or one is out of range', () => {
    const none = parseHighlightSourceFetchFacts(factsItem({ streamingData: undefined }), 720);
    expect([none.width, none.height, none.reportedBytes]).toEqual([null, null, null]);
    const low = parseHighlightSourceFetchFacts(factsItem(), 200);
    expect(low.height).toBeNull();
  });

  it('keeps a missing size as null and ignores a bad format entry', () => {
    const item = factsItem({
      streamingData: { formats: [{ height: 480, width: 854 }, 'junk'], adaptiveFormats: [] },
    });
    expect(parseHighlightSourceFetchFacts(item, 720)).toMatchObject({
      height: 480,
      width: 854,
      reportedBytes: null,
    });
  });

  it('cleans the title to one line of plain text', () => {
    const item = factsItem({ title: '  Hello\u0000   world\n ' });
    expect(parseHighlightSourceFetchFacts(item, 720).title).toBe('Hello world');
    expect(parseHighlightSourceFetchFacts(factsItem({ title: '   ' }), 720).title).toBeNull();
  });

  it('refuses a missing, zero, negative or infinite length of an ordinary video', () => {
    for (const duration of [undefined, null, 0, -4, Number.POSITIVE_INFINITY, 'x']) {
      noResult(() => parseHighlightSourceFetchFacts(factsItem({ duration }), 720));
    }
  });

  it('accepts a live or private video with no length so the caller can refuse it by its own code', () => {
    expect(
      parseHighlightSourceFetchFacts(factsItem({ duration: 0, isLive: true }), 720),
    ).toMatchObject({
      isLive: true,
      durationMs: 0,
    });
    expect(
      parseHighlightSourceFetchFacts(factsItem({ duration: undefined, isPrivate: true }), 720),
    ).toMatchObject({ isPrivate: true, durationMs: 0 });
  });

  it('refuses an item without an id or a wrong flag type, or something that is no object', () => {
    noResult(() => parseHighlightSourceFetchFacts(factsItem({ id: undefined }), 720));
    noResult(() => parseHighlightSourceFetchFacts(factsItem({ isLive: 'yes' }), 720));
    noResult(() => parseHighlightSourceFetchFacts(undefined, 720));
    noResult(() => parseHighlightSourceFetchFacts('video', 720));
  });
});

describe('isHighlightSourceFetchLinkAllowed', () => {
  it('allows https on the vendor host and its parent domain, default port or 443', () => {
    expect(isHighlightSourceFetchLinkAllowed(LINK_URL)).toBe(true);
    expect(isHighlightSourceFetchLinkAllowed('https://fastsaver.io/dl?id=1')).toBe(true);
    expect(isHighlightSourceFetchLinkAllowed('https://other.fastsaver.io:443/dl')).toBe(true);
    expect(isHighlightSourceFetchLinkAllowed('https://SYRAX.FastSaver.io/dl')).toBe(true);
  });

  it('refuses a plain http link, a foreign host and a look-alike host', () => {
    expect(isHighlightSourceFetchLinkAllowed('http://syrax.fastsaver.io/dl')).toBe(false);
    expect(isHighlightSourceFetchLinkAllowed('https://example.com/dl')).toBe(false);
    expect(isHighlightSourceFetchLinkAllowed('https://evilfastsaver.io/dl')).toBe(false);
    expect(isHighlightSourceFetchLinkAllowed('https://fastsaver.io.evil.test/dl')).toBe(false);
    expect(isHighlightSourceFetchLinkAllowed('https://127.0.0.1/dl')).toBe(false);
  });

  it('refuses another port, credentials, a bad or oversized address', () => {
    expect(isHighlightSourceFetchLinkAllowed('https://syrax.fastsaver.io:8443/dl')).toBe(false);
    expect(isHighlightSourceFetchLinkAllowed('https://user:pw@syrax.fastsaver.io/dl')).toBe(false);
    expect(isHighlightSourceFetchLinkAllowed('https://user@syrax.fastsaver.io/dl')).toBe(false);
    expect(isHighlightSourceFetchLinkAllowed('syrax.fastsaver.io/dl')).toBe(false);
    expect(isHighlightSourceFetchLinkAllowed(`${LINK_URL}&x=${'a'.repeat(2100)}`)).toBe(false);
  });
});

describe('highlightSourceFetchExtensionOf', () => {
  it('is the lower-case extension after the last dot when it is a known container', () => {
    expect(highlightSourceFetchExtensionOf('Me at the zoo (720p, h264).mp4')).toBe('mp4');
    expect(highlightSourceFetchExtensionOf('a.b.c.WEBM')).toBe('webm');
    expect(highlightSourceFetchExtensionOf('x.mkv')).toBe('mkv');
    expect(highlightSourceFetchExtensionOf('x.mov')).toBe('mov');
  });

  it('is null for anything else', () => {
    expect(highlightSourceFetchExtensionOf('x.exe')).toBeNull();
    expect(highlightSourceFetchExtensionOf('x.mp3')).toBeNull();
    expect(highlightSourceFetchExtensionOf('no extension')).toBeNull();
    expect(highlightSourceFetchExtensionOf('')).toBeNull();
  });
});

describe('parseHighlightSourceFetchLink', () => {
  it('reads the link, the extension and the quality asked for', () => {
    expect(parseHighlightSourceFetchLink(linkItem(), 720, VIDEO_ID)).toEqual({
      url: LINK_URL,
      extension: 'mp4',
      height: 720,
    });
  });

  it('refuses a refusal item, another video, a bad link, a wrong extension and junk', () => {
    const refused = { ok: false, inputUrl: WATCH_URL, error: 'download.failed' };
    noResult(() => parseHighlightSourceFetchLink(refused, 720, VIDEO_ID));
    noResult(() =>
      parseHighlightSourceFetchLink(linkItem({ video_id: 'AAAAAAAAAAA' }), 720, VIDEO_ID),
    );
    noResult(() => parseHighlightSourceFetchLink(linkItem({ video_id: undefined }), 720, VIDEO_ID));
    noResult(() =>
      parseHighlightSourceFetchLink(
        linkItem({ download_url: 'https://example.com/a.mp4' }),
        720,
        VIDEO_ID,
      ),
    );
    noResult(() =>
      parseHighlightSourceFetchLink(
        linkItem({ download_url: 'https://u:p@syrax.fastsaver.io/dl' }),
        720,
        VIDEO_ID,
      ),
    );
    noResult(() =>
      parseHighlightSourceFetchLink(linkItem({ download_url: undefined }), 720, VIDEO_ID),
    );
    noResult(() => parseHighlightSourceFetchLink(linkItem({ filename: 'x.exe' }), 720, VIDEO_ID));
    noResult(() => parseHighlightSourceFetchLink(linkItem({ filename: undefined }), 720, VIDEO_ID));
    noResult(() => parseHighlightSourceFetchLink(null, 720, VIDEO_ID));
    noResult(() => parseHighlightSourceFetchLink({ ok: 'yes' }, 720, VIDEO_ID));
  });

  it('throws the typed error', () => {
    expect(() => parseHighlightSourceFetchLink(null, 720, VIDEO_ID)).toThrow(
      HighlightSourceFetchError,
    );
  });
});

describe('the account answer', () => {
  it('reads the plan name, else its id, and nothing else of the body', () => {
    const body = { data: { plan: { id: 'FREE', name: 'Free' }, proxy: { password: 'secret' } } };
    expect(parseHighlightSourceFetchPlan(body)).toBe('Free');
    expect(parseHighlightSourceFetchPlan({ data: { plan: { id: 'FREE' } } })).toBe('FREE');
    expect(parseHighlightSourceFetchPlan({ data: {} })).toBeNull();
    expect(parseHighlightSourceFetchPlan({ data: { plan: 'junk' } })).toBeNull();
  });

  it('keeps no other key of the body in what it returns', () => {
    const plan = parseHighlightSourceFetchPlan({ data: { plan: { id: 'FREE' }, token: 'secret' } });
    expect(JSON.stringify(plan)).not.toContain('secret');
  });

  it('refuses a body that is not the account shape', () => {
    noResult(() => parseHighlightSourceFetchPlan({ nope: true }));
    noResult(() => parseHighlightSourceFetchPlan(null));
  });
});

describe('parseHighlightSourceFetchCreditLeft', () => {
  const limits = (cap: unknown, used: unknown) => ({
    data: { limits: { maxMonthlyUsageUsd: cap }, current: { monthlyUsageUsd: used } },
  });

  it('is the cap minus the usage, never negative', () => {
    expect(parseHighlightSourceFetchCreditLeft(limits(5, 0.006))).toBe(4.994);
    expect(parseHighlightSourceFetchCreditLeft(limits(5, 7))).toBe(0);
  });

  it('is null unless both figures are clearly there', () => {
    expect(parseHighlightSourceFetchCreditLeft(limits(5, undefined))).toBeNull();
    expect(parseHighlightSourceFetchCreditLeft(limits(undefined, 1))).toBeNull();
    expect(parseHighlightSourceFetchCreditLeft(limits('5', 1))).toBeNull();
    expect(parseHighlightSourceFetchCreditLeft(limits(-1, 1))).toBeNull();
    expect(parseHighlightSourceFetchCreditLeft({ data: {} })).toBeNull();
    expect(parseHighlightSourceFetchCreditLeft('junk')).toBeNull();
  });
});
