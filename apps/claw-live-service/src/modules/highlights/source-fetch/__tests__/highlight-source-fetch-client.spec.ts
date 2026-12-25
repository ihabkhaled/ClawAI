import { Logger } from '@nestjs/common';

import { HighlightSourceFetchClient } from '../clients/highlight-source-fetch.client';
import { HIGHLIGHT_SOURCE_FETCH_MAX_BODY_BYTES } from '../constants/highlight-source-fetch-vendor.constants';
import {
  factsItem,
  FETCH_TOKEN,
  jsonResponse,
  LINK_URL,
  linkItem,
  VIDEO_ID,
  WATCH_URL,
} from './support/highlight-source-fetch-fixtures';

const ORIGIN = 'https://vendor.test';

type FetchCall = { url: string; init: RequestInit };

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

let fetchMock: ReturnType<typeof vi.fn<FetchFn>>;
let warn: ReturnType<typeof vi.spyOn>;
let client: HighlightSourceFetchClient;

const calls = (): FetchCall[] => fetchMock.mock.calls.map(([url, init]) => ({ url, init }));

const rejectsWith = async (work: Promise<unknown>, failure: string) =>
  expect(
    await work.then(
      () => null,
      (error: unknown) => error,
    ),
  ).toMatchObject({ failure });

/** A fetch that never answers until its own signal aborts, as a stuck vendor does. */
const hangs: FetchFn = (_url, init) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
  });

beforeEach(() => {
  fetchMock = vi.fn<FetchFn>();
  vi.stubGlobal('fetch', fetchMock);
  warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  client = new HighlightSourceFetchClient(ORIGIN);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('facts', () => {
  it('runs the facts actor synchronously and maps the item', async () => {
    fetchMock.mockResolvedValue(jsonResponse([factsItem()]));
    const facts = await client.facts(FETCH_TOKEN, WATCH_URL, 60_000, undefined, 720);
    expect(facts).toMatchObject({
      videoId: VIDEO_ID,
      durationMs: 19_000,
      height: 720,
      reportedBytes: 5_000_000,
    });
    const [call] = calls();
    expect(call!.url).toBe(
      `${ORIGIN}/v2/acts/apidojo~youtube-scraper/run-sync-get-dataset-items?timeout=55`,
    );
    expect(call!.init.method).toBe('POST');
    expect(call!.init.headers).toMatchObject({ authorization: `Bearer ${FETCH_TOKEN}` });
    expect(JSON.parse(call!.init.body as string)).toEqual({ startUrls: [WATCH_URL], maxItems: 1 });
  });

  it('sends the address built from the video id, not the text it was given', async () => {
    fetchMock.mockResolvedValue(jsonResponse([factsItem()]));
    await client.facts(FETCH_TOKEN, `${WATCH_URL}&list=PL1&t=9#frag`, 60_000);
    expect(JSON.parse(calls()[0]!.init.body as string).startUrls).toEqual([WATCH_URL]);
  });

  it('keeps the actor timeout at 20 seconds at least', async () => {
    fetchMock.mockResolvedValue(jsonResponse([factsItem()]));
    await client.facts(FETCH_TOKEN, WATCH_URL, 10_000);
    expect(calls()[0]!.url).toContain('timeout=20');
  });

  it('refuses an address that names no YouTube video without calling the vendor', async () => {
    await rejectsWith(client.facts(FETCH_TOKEN, 'https://vimeo.com/76979871', 60_000), 'NO_RESULT');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps 401 and 403 to REJECTED', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 401));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'REJECTED');
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 403));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'REJECTED');
  });

  it('maps a 5xx, a 429 and a network error to UNREACHABLE', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 502));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'UNREACHABLE');
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 429));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'UNREACHABLE');
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'UNREACHABLE');
  });

  it('maps a timeout to UNREACHABLE', async () => {
    fetchMock.mockImplementation(hangs);
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 30), 'UNREACHABLE');
  });

  it('maps an abort by the caller to UNREACHABLE', async () => {
    fetchMock.mockImplementation(hangs);
    const controller = new AbortController();
    const work = client.facts(FETCH_TOKEN, WATCH_URL, 60_000, controller.signal);
    controller.abort();
    await rejectsWith(work, 'UNREACHABLE');
  });

  it('maps another status, an empty list, a non-array and bad JSON to NO_RESULT', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 400));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'NO_RESULT');
    fetchMock.mockResolvedValueOnce(jsonResponse([]));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'NO_RESULT');
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'x' }));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'NO_RESULT');
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 201 }));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'NO_RESULT');
    fetchMock.mockResolvedValueOnce(jsonResponse([{ nothing: true }]));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'NO_RESULT');
  });

  it('refuses a body over the cap before parsing it', async () => {
    const huge = JSON.stringify([
      factsItem({ title: 'x'.repeat(HIGHLIGHT_SOURCE_FETCH_MAX_BODY_BYTES) }),
    ]);
    fetchMock.mockResolvedValue(new Response(huge, { status: 201 }));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'NO_RESULT');
  });

  it('does not follow a redirect with the token', async () => {
    fetchMock.mockResolvedValue(jsonResponse([factsItem()]));
    await client.facts(FETCH_TOKEN, WATCH_URL, 60_000);
    expect(calls()[0]!.init.redirect).toBe('error');
  });
});

describe('downloadLink', () => {
  it('runs the download actor with the format word and maps the link', async () => {
    fetchMock.mockResolvedValue(jsonResponse([linkItem()]));
    const link = await client.downloadLink(FETCH_TOKEN, WATCH_URL, 720, 120_000);
    expect(link).toEqual({ url: LINK_URL, extension: 'mp4', height: 720 });
    const [call] = calls();
    expect(call!.url).toBe(
      `${ORIGIN}/v2/acts/coder2077~youtube-video-downloader/run-sync-get-dataset-items?timeout=115`,
    );
    expect(JSON.parse(call!.init.body as string)).toEqual({ urls: [WATCH_URL], format: '720p' });
  });

  it('maps an ok:false item (a live stream) to NO_RESULT', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse([{ ok: false, inputUrl: WATCH_URL, error: 'download.failed' }]),
    );
    await rejectsWith(client.downloadLink(FETCH_TOKEN, WATCH_URL, 720, 120_000), 'NO_RESULT');
  });

  it('refuses a link on a foreign host, with credentials, or with an unknown extension', async () => {
    for (const item of [
      linkItem({ download_url: 'https://evil.test/a.mp4' }),
      linkItem({ download_url: 'https://user:pw@syrax.fastsaver.io/dl' }),
      linkItem({ filename: 'a.exe' }),
      linkItem({ video_id: 'AAAAAAAAAAA' }),
    ]) {
      fetchMock.mockResolvedValueOnce(jsonResponse([item]));
      await rejectsWith(client.downloadLink(FETCH_TOKEN, WATCH_URL, 720, 120_000), 'NO_RESULT');
    }
  });

  it('maps a refused key and a down vendor', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 401));
    await rejectsWith(client.downloadLink(FETCH_TOKEN, WATCH_URL, 720, 120_000), 'REJECTED');
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 503));
    await rejectsWith(client.downloadLink(FETCH_TOKEN, WATCH_URL, 720, 120_000), 'UNREACHABLE');
  });
});

describe('account', () => {
  const limits = { data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0.5 } } };

  it('returns the plan and the credit left, and nothing else of the bodies', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          { data: { plan: { id: 'FREE', name: 'Free' }, proxy: { password: 'pw-secret' } } },
          200,
        ),
      )
      .mockResolvedValueOnce(jsonResponse(limits, 200));
    const account = await client.account(FETCH_TOKEN, 30_000);
    expect(account).toEqual({ plan: 'Free', creditLeftUsd: 4.5 });
    expect(JSON.stringify(account)).not.toContain('pw-secret');
    expect(calls().map((call) => call.url)).toEqual([
      `${ORIGIN}/v2/users/me`,
      `${ORIGIN}/v2/users/me/limits`,
    ]);
    expect(calls()[0]!.init.method).toBe('GET');
  });

  it('gives a null credit when the limits call fails or says nothing clear', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: { plan: { id: 'FREE' } } }, 200))
      .mockResolvedValueOnce(jsonResponse({}, 500));
    expect(await client.account(FETCH_TOKEN, 30_000)).toEqual({
      plan: 'FREE',
      creditLeftUsd: null,
    });
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: { plan: { id: 'FREE' } } }, 200))
      .mockResolvedValueOnce(jsonResponse({ data: {} }, 200));
    expect(await client.account(FETCH_TOKEN, 30_000)).toEqual({
      plan: 'FREE',
      creditLeftUsd: null,
    });
  });

  it('refuses a rejected key on either call, and an unreadable account body', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 401));
    await rejectsWith(client.account(FETCH_TOKEN, 30_000), 'REJECTED');
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ data: { plan: { id: 'FREE' } } }, 200))
      .mockResolvedValueOnce(jsonResponse({}, 403));
    await rejectsWith(client.account(FETCH_TOKEN, 30_000), 'REJECTED');
    fetchMock.mockResolvedValueOnce(jsonResponse({ nope: 1 }, 200));
    await rejectsWith(client.account(FETCH_TOKEN, 30_000), 'NO_RESULT');
  });
});

describe('what is logged', () => {
  it('never carries the token, the link, the watch address or the vendor body', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse([linkItem({ download_url: 'https://evil.test/a.mp4?sig=SECRETSIG' })]),
      )
      .mockResolvedValueOnce(jsonResponse({ secret: 'VENDORBODY' }, 401))
      .mockRejectedValueOnce(new Error(`boom ${FETCH_TOKEN}`));
    await client.downloadLink(FETCH_TOKEN, WATCH_URL, 720, 120_000).catch(() => {});
    await client.facts(FETCH_TOKEN, WATCH_URL, 60_000).catch(() => {});
    await client.facts(FETCH_TOKEN, WATCH_URL, 60_000).catch(() => {});
    const lines = warn.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      for (const secret of [FETCH_TOKEN, 'SECRETSIG', 'evil.test', VIDEO_ID, 'VENDORBODY']) {
        expect(line).not.toContain(secret);
      }
    }
    expect(lines).toEqual([
      'source fetch coder2077~youtube-video-downloader: NO_RESULT',
      'source fetch apidojo~youtube-scraper http 401: REJECTED',
      'source fetch apidojo~youtube-scraper: UNREACHABLE',
    ]);
  });
});

describe('the default origin', () => {
  it('is the vendor origin when none is injected', async () => {
    fetchMock.mockResolvedValue(jsonResponse([factsItem()]));
    await new HighlightSourceFetchClient().facts(FETCH_TOKEN, WATCH_URL, 60_000);
    expect(calls()[0]!.url.startsWith('https://api.apify.com/v2/acts/')).toBe(true);
  });
});

describe('a vendor plan limit', () => {
  const noResults = () => jsonResponse(Array.from({ length: 10 }, () => ({ noResults: 'True' })));
  const lastRun = (statusMessage: string) => jsonResponse({ data: { statusMessage } }, 200);

  it('is told apart from a missing video by the last run status', async () => {
    fetchMock
      .mockResolvedValueOnce(noResults())
      .mockResolvedValueOnce(
        lastRun('Your run has finished. Please subscribe to a paid plan on Apify.'),
      );
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'PLAN_LIMIT');
    expect(calls()[1]!.url).toBe(`${ORIGIN}/v2/acts/apidojo~youtube-scraper/runs/last`);
    expect(calls()[1]!.init.method).toBe('GET');
  });

  it('stays NO_RESULT when the last run does not ask for a plan', async () => {
    fetchMock.mockResolvedValueOnce(noResults()).mockResolvedValueOnce(lastRun('Finished.'));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'NO_RESULT');
  });

  it('stays NO_RESULT when the last run cannot be read', async () => {
    fetchMock.mockResolvedValueOnce(noResults()).mockResolvedValueOnce(jsonResponse({}, 500));
    await rejectsWith(client.facts(FETCH_TOKEN, WATCH_URL, 60_000), 'NO_RESULT');
  });
});
