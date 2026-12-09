// Platform links of a turn (ADR-271): describe, decide, and only then download as the user's own file.
import { type Mock, vi } from 'vitest';
import { type MediaLinkDescription, MediaLinkFailureCode } from '@claw/shared-types';

import { MediaLinkOrigin } from '../../../../common/enums/media-link-origin.enum';
import { MediaTranscriptRefusal } from '../../../../common/enums/media-transcript-refusal.enum';
import { MediaWatchRefusal } from '../../../../common/enums/media-watch-refusal.enum';
import { NarrationKind } from '../../../../common/enums/narration-kind.enum';
import { RoutingMode } from '../../../../generated/prisma';
import type { MediaLinkClient } from '../../clients/media-link.client';
import type { MediaLinkClaimStore } from '../../repositories/media-link-claim.store';
import type { AccessControlService } from '../../services/access-control.service';
import type { NarrationService } from '../../services/narration.service';
import type { ResearchGateService } from '../../services/research-gate.service';
import type { StoredMediaLink } from '../../types/media-link-turn.types';
import { localOnlyTurnOf, runInLocalOnlyScope } from '../../utilities/local-only-turn.utility';
import { MediaLinkManager } from '../media-link.manager';

const url = (id: number | string): string => `https://video.example.test/watch?v=${String(id)}`;

function description(overrides: Partial<MediaLinkDescription> = {}): MediaLinkDescription {
  return {
    platform: 'youtube',
    canonicalUrl: url(1),
    title: 'Launch day',
    description: 'We launch.',
    uploader: 'Acme',
    tags: [],
    durationSeconds: 120,
    thumbnailUrl: null,
    captionLanguage: null,
    captionSource: null,
    transcript: [],
    ...overrides,
  };
}

type Setup = {
  describe: Mock;
  fetch: Mock;
  askPlanner: Mock;
  maxVideoSecondsFor: Mock;
  append: Mock;
  transcriptRefusal: Mock;
  claim: Mock;
  done: Mock;
  release: Mock;
  manager: MediaLinkManager;
};

/** `watch` is the planner's raw reply; null means no planner answered. */
function setup(watch: number[] | null = [1], info: Partial<MediaLinkDescription> = {}): Setup {
  const describeLinks = vi.fn(async (_userId: string, urls: readonly string[]) =>
    urls.map((link) => ({
      url: link,
      ok: true,
      description: description({ canonicalUrl: link, ...info }),
    })),
  );
  const fetch = vi.fn(async () => ({ ok: true, fileId: 'file-1', durationSeconds: 120 }));
  const askPlanner = vi.fn(
    async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
      watch === null ? null : parse(JSON.stringify({ watch })),
  );
  const maxVideoSecondsFor = vi.fn(async () => 600);
  const append = vi.fn(async () => Promise.resolve());
  const claim = vi.fn(async (): Promise<string | null> => null);
  const done = vi.fn(async () => Promise.resolve());
  const release = vi.fn(async () => Promise.resolve());
  const transcriptRefusal = vi.fn(async (): Promise<MediaTranscriptRefusal | null> => null);
  const manager = new MediaLinkManager(
    {
      describe: describeLinks,
      fetch,
      ingestionState: vi.fn(async () => 'COMPLETED'),
      transcriptRefusal,
    } as unknown as MediaLinkClient,
    { askPlanner } as unknown as ResearchGateService,
    { maxVideoSecondsFor } as unknown as AccessControlService,
    { append } as unknown as NarrationService,
    undefined,
    { claim, done, release } as unknown as MediaLinkClaimStore,
  );
  return {
    describe: describeLinks,
    fetch,
    askPlanner,
    maxVideoSecondsFor,
    append,
    transcriptRefusal,
    claim,
    done,
    release,
    manager,
  };
}

const turn = (text: string) => ({ userId: 'user-1', threadId: 'thread-1', text });
const narrated = (append: Mock): string[] =>
  append.mock.calls.map(([, entry]) => (entry as { kind: string }).kind);

describe('MediaLinkManager', () => {
  it('downloads as the user, within the plan length, only what the planner asks to watch', async () => {
    const h = setup([1]);

    const result = await h.manager.prepare(turn(`what colour is the car? ${url(1)}`));

    expect(h.describe).toHaveBeenCalledWith('user-1', [url(1)]);
    expect(h.fetch).toHaveBeenCalledWith(
      { userId: 'user-1', url: url(1), maxDurationSeconds: 600 },
      expect.any(AbortSignal),
    );
    expect(result.fileIds).toEqual(['file-1']);
    expect(narrated(h.append)).toEqual([
      NarrationKind.MEDIA_LINK_READ,
      NarrationKind.MEDIA_LINK_DOWNLOADING,
      NarrationKind.MEDIA_LINK_TRANSCRIBING,
    ]);
  });

  it.each([
    ['the planner says no', []],
    ['no planner answers', null],
  ])('reads text only when %s', async (_name, watch) => {
    const h = setup(watch);

    const result = await h.manager.prepare(turn(url(1)));

    expect(result.links).toHaveLength(1);
    expect(result.fileIds).toEqual([]);
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.maxVideoSecondsFor).not.toHaveBeenCalled();
  });

  it('names the site in the work log, never the platform code', async () => {
    const h = setup([], {
      platform: 'YOUTUBE',
      canonicalUrl: 'https://www.youtube.com/watch?v=1',
    });

    await h.manager.prepare(turn(url(1)));

    expect(h.append).toHaveBeenCalledWith('thread-1', {
      kind: NarrationKind.MEDIA_LINK_READ,
      params: { title: 'Launch day', platform: 'youtube.com' },
    });
  });

  it('changes nothing for a link that is not a platform page', async () => {
    const h = setup();
    h.describe.mockResolvedValue([
      { url: url(1), ok: false, code: MediaLinkFailureCode.UNSUPPORTED_LINK },
    ]);

    await expect(h.manager.prepare(turn(url(1)))).resolves.toEqual({ links: [], fileIds: [] });
    expect(h.askPlanner).not.toHaveBeenCalled();
    expect(h.append).not.toHaveBeenCalled();
  });

  it.each([
    ['video is off on the plan', 0, MediaWatchRefusal.PLAN_DISABLED],
    ['the video is longer than the plan', 60, MediaWatchRefusal.PLAN_TOO_LONG],
    ['the plan cannot be read', undefined, MediaWatchRefusal.PLAN_UNKNOWN],
  ])('does not download when %s', async (_name, limit, refusal) => {
    const h = setup([1]);
    h.maxVideoSecondsFor.mockResolvedValue(limit);

    const result = await h.manager.prepare(turn(url(1)));

    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.links[0]?.refusal).toBe(refusal);
    expect(narrated(h.append)).toContain(NarrationKind.MEDIA_LINK_SKIPPED);
  });

  it('fails closed when the plan lookup throws', async () => {
    const h = setup([1]);
    h.maxVideoSecondsFor.mockRejectedValue(new Error('auth down'));

    const result = await h.manager.prepare(turn(url(1)));

    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.links[0]?.refusal).toBe(MediaWatchRefusal.PLAN_UNKNOWN);
  });

  it('never asks for more than the platform video cap, whatever the plan says', async () => {
    const h = setup([1]);
    h.maxVideoSecondsFor.mockResolvedValue(null);

    await h.manager.prepare(turn(url(1)));

    expect(h.fetch.mock.calls[0]?.[0]).toMatchObject({ maxDurationSeconds: 1_800 });
  });

  it('downloads nothing on a local-only turn', async () => {
    const h = setup([1]);

    const result = await runInLocalOnlyScope(
      localOnlyTurnOf(RoutingMode.LOCAL_ONLY, RoutingMode.LOCAL_ONLY, []),
      () => h.manager.prepare(turn(url(1))),
    );

    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.links[0]?.refusal).toBe(MediaWatchRefusal.LOCAL_ONLY);
  });

  it('keeps the text and says why when the download is refused (rate limit)', async () => {
    const h = setup([1]);
    h.fetch.mockResolvedValue({ ok: false, code: MediaLinkFailureCode.LIMIT_REACHED });

    const result = await h.manager.prepare(turn(url(1)));

    expect(result.fileIds).toEqual([]);
    expect(result.links[0]?.failureCode).toBe(MediaLinkFailureCode.LIMIT_REACHED);
    expect(h.append).toHaveBeenLastCalledWith('thread-1', {
      kind: NarrationKind.MEDIA_LINK_FAILED,
      params: { code: MediaLinkFailureCode.LIMIT_REACHED, host: 'video.example.test' },
    });
  });

  it('watches at most two pasted videos and one found by search, whatever the model lists', async () => {
    const h = setup([1, 2, 3, 4, 5, 9]);

    const result = await h.manager.prepare({
      ...turn(`${url(1)} ${url(2)} ${url(3)}`),
      searchUrls: [url('s1'), url('s2')],
    });

    expect(h.describe.mock.calls[0]?.[1]).toEqual([url(1), url(2), url(3)]);
    expect(h.fetch.mock.calls.map(([request]) => (request as { url: string }).url)).toEqual([
      url(1),
      url(2),
      url('s1'),
    ]);
    expect(result.links.filter((link) => link.origin === MediaLinkOrigin.SEARCH)).toHaveLength(2);
  });

  const known: StoredMediaLink = {
    url: url(1),
    origin: MediaLinkOrigin.PASTED,
    platform: 'youtube',
    canonicalUrl: url(1),
    title: 'Launch day',
    description: '',
    uploader: null,
    durationSeconds: 120,
    captionLanguage: null,
    captionSource: null,
    transcript: [],
    fileId: 'file-old',
  };

  it('neither reads nor downloads again what an earlier turn read', async () => {
    const h = setup([1]);

    const result = await h.manager.prepare({ ...turn(url(1)), known: [known] });

    expect(h.describe).toHaveBeenCalledWith('user-1', []);
    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.fileIds).toEqual(['file-old']);
  });

  it('tries again a link an earlier turn could not read', async () => {
    const h = setup([]);

    await h.manager.prepare({
      ...turn(url(1)),
      known: [{ ...known, fileId: undefined, failureCode: MediaLinkFailureCode.TIMEOUT }],
    });

    expect(h.describe).toHaveBeenCalledWith('user-1', [url(1)]);
  });

  it('reads only the search results when the pasted links were read already', async () => {
    const h = setup([]);

    await h.manager.prepare({
      ...turn(url(1)),
      searchUrls: [url('s1')],
      searchOnly: true,
    });

    expect(h.describe.mock.calls.flatMap(([, urls]) => urls as string[])).toEqual([url('s1')]);
  });

  it("downloads a post's picture when the planner needs to see it, whatever the video plan says", async () => {
    const h = setup([1], { durationSeconds: null, title: 'A chart', platform: 'x' });
    h.maxVideoSecondsFor.mockResolvedValue(0);
    h.fetch.mockResolvedValue({ ok: true, fileId: 'picture-1', durationSeconds: 0 });

    const result = await h.manager.prepare(turn(`what does the chart show? ${url(1)}`));

    expect(h.askPlanner.mock.calls[0]?.[0]).toContain('kind=picture or text post');
    expect(h.maxVideoSecondsFor).not.toHaveBeenCalled();
    expect(result.fileIds).toEqual(['picture-1']);
    expect(h.append).toHaveBeenLastCalledWith('thread-1', {
      kind: NarrationKind.MEDIA_LINK_DOWNLOADING,
      params: { title: 'A chart', media: 'image' },
    });
  });

  it('leaves a picture alone when the planner does not need it, and on a local-only turn', async () => {
    const unneeded = setup([], { durationSeconds: null });
    await unneeded.manager.prepare(turn(url(1)));
    const local = setup([1], { durationSeconds: null });
    await runInLocalOnlyScope(
      localOnlyTurnOf(RoutingMode.LOCAL_ONLY, RoutingMode.LOCAL_ONLY, []),
      () => local.manager.prepare(turn(url(1))),
    );

    expect(unneeded.fetch).not.toHaveBeenCalled();
    expect(local.fetch).not.toHaveBeenCalled();
  });

  it('never fails the turn', async () => {
    const h = setup([1]);
    h.append.mockRejectedValue(new Error('redis down'));

    await expect(h.manager.prepare(turn(url(1)))).resolves.toEqual({ links: [], fileIds: [] });
  });

  const readBefore = (overrides: Partial<StoredMediaLink> = {}): StoredMediaLink => ({
    url: url(7),
    origin: MediaLinkOrigin.PASTED,
    platform: 'youtube',
    canonicalUrl: url(7),
    title: 'Launch day',
    description: 'We launch.',
    uploader: 'Acme',
    durationSeconds: 120,
    captionLanguage: 'en',
    captionSource: 'auto',
    transcript: [{ startMs: 0, text: 'hello' }],
    ...overrides,
  });

  it('downloads a link an earlier turn only read, when the follow-up needs to see it', async () => {
    const h = setup([1]);

    const result = await h.manager.prepare({
      ...turn('what colour was the car in it?'),
      known: [readBefore({ refusal: MediaWatchRefusal.LOCAL_ONLY })],
    });

    expect(h.describe.mock.calls.flatMap(([, urls]) => urls as string[])).toEqual([]);
    expect(h.askPlanner.mock.calls[0]?.[0]).toContain('from=earlier in this conversation');
    expect(h.fetch).toHaveBeenCalledWith(
      { userId: 'user-1', url: url(7), maxDurationSeconds: 600 },
      expect.any(AbortSignal),
    );
    expect(result.fileIds).toEqual(['file-1']);
    expect(result.links).toEqual([expect.objectContaining({ url: url(7), fileId: 'file-1' })]);
    expect(result.links[0]?.refusal).toBeUndefined();
  });

  it.each([
    ['the planner says text is enough', []],
    ['no planner answers', null],
  ])('keeps an earlier link as it was when %s', async (_name, watch) => {
    const h = setup(watch);

    const result = await h.manager.prepare({ ...turn('thanks'), known: [readBefore()] });

    expect(result).toEqual({ links: [], fileIds: [] });
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['was downloaded already', { fileId: 'file-0' }],
    ['could not be read', { failureCode: MediaLinkFailureCode.UNAVAILABLE }],
  ])('does not offer an earlier link that %s', async (_name, state) => {
    const h = setup([1]);

    await h.manager.prepare({ ...turn('and the car?'), known: [readBefore(state)] });

    expect(h.askPlanner).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('downloads nothing for an earlier link in a local-only turn', async () => {
    const h = setup([1]);

    await runInLocalOnlyScope(localOnlyTurnOf(RoutingMode.LOCAL_ONLY, null, []), async () => {
      const result = await h.manager.prepare({ ...turn('show me'), known: [readBefore()] });
      expect(result.links[0]?.refusal).toBe(MediaWatchRefusal.LOCAL_ONLY);
    });

    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('watches no second search video for a message that already had one watched', async () => {
    const h = setup([1]);

    const result = await h.manager.prepare({
      ...turn('what happens in the launch video?'),
      searchUrls: [url(3)],
      searchOnly: true,
      searchWatched: 1,
    });

    expect(result.links).toHaveLength(1);
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it.each(Object.values(MediaTranscriptRefusal))(
    'says in the work log that credit (%s) stopped the transcript, and keeps the video',
    async (refusal) => {
      const h = setup([1]);
      h.transcriptRefusal.mockResolvedValue(refusal);

      const result = await h.manager.prepare(turn(url(1)));

      expect(h.transcriptRefusal).toHaveBeenCalledWith('file-1', 'user-1');
      expect(result.links[0]).toMatchObject({ fileId: 'file-1', transcriptRefusal: refusal });
      expect(h.append).toHaveBeenCalledWith('thread-1', {
        kind: NarrationKind.MEDIA_LINK_NO_TRANSCRIPT,
        params: { reason: refusal, title: 'Launch day' },
      });
    },
  );

  // Security review: nothing may make the user pay for one video twice.
  const SHORT = 'https://video.example.test/s/1';

  it('keeps the paid download when an older copy of the link has none', async () => {
    const h = setup([1]);

    const result = await h.manager.prepare({
      ...turn(`what is shown in ${url(7)}`),
      known: [readBefore({ fileId: 'already-paid' }), readBefore()],
    });

    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.fileIds).toEqual(['already-paid']);
  });

  it('downloads one video once when it is pasted in one form and found in another', async () => {
    const h = setup([1, 2], { canonicalUrl: url(1) });

    const result = await h.manager.prepare({ ...turn(SHORT), searchUrls: [url(1)] });

    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(result.links).toHaveLength(1);
  });

  it.each([
    ['its canonical address', url(7)],
    ['a third spelling of it', 'https://video.example.test/watch?v=7&t=5'],
  ])('reuses a downloaded video pasted again by %s', async (_name, pasted) => {
    const h = setup([1], { canonicalUrl: url(7) });

    const result = await h.manager.prepare({
      ...turn(pasted),
      known: [readBefore({ url: SHORT, fileId: 'already-paid' })],
    });

    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.fileIds).toEqual(['already-paid']);
  });

  it('reuses what the edited message itself had downloaded, without offering it otherwise', async () => {
    const h = setup([1], { canonicalUrl: url(7) });
    const own = readBefore({ fileId: 'already-paid' });

    const result = await h.manager.prepare({ ...turn(SHORT), reusable: [own] });

    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.fileIds).toEqual(['already-paid']);
    await expect(
      h.manager.prepare({ ...turn('never mind'), reusable: [readBefore()] }),
    ).resolves.toEqual({ links: [], fileIds: [] });
  });

  it('never offers a video a web search found as a follow-up download', async () => {
    const h = setup([1]);

    await h.manager.prepare({
      ...turn('show me'),
      known: [readBefore({ origin: MediaLinkOrigin.SEARCH })],
    });

    expect(h.askPlanner).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('asks for a picture only, never a video, when the link is a picture post', async () => {
    const h = setup([1], { durationSeconds: null });

    await h.manager.prepare(turn(url(1)));

    expect(h.fetch.mock.calls[0]?.[0]).toMatchObject({ maxDurationSeconds: 0 });
  });

  it('takes the file another send is already downloading instead of downloading it again', async () => {
    const h = setup([1]);
    h.claim.mockResolvedValueOnce('pending').mockResolvedValueOnce('file-of-the-other-send');

    const result = await h.manager.prepare(turn(url(1)));

    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.fileIds).toEqual(['file-of-the-other-send']);
  });

  it('records its download for the next send, and frees the claim when it fails', async () => {
    const h = setup([1]);

    await h.manager.prepare(turn(url(1)));
    expect(h.done).toHaveBeenCalledWith('thread-1', url(1), 'file-1');

    h.fetch.mockResolvedValueOnce({ ok: false, code: MediaLinkFailureCode.TIMEOUT });
    await h.manager.prepare(turn(url(1)));
    expect(h.release).toHaveBeenCalledWith('thread-1', url(1));
  });

  it('downloads nothing when it cannot tell whether another send is downloading it', async () => {
    const h = setup([1]);
    h.claim.mockRejectedValue(new Error('redis down'));

    const result = await h.manager.prepare(turn(url(1)));

    expect(h.fetch).not.toHaveBeenCalled();
    expect(result.links).toHaveLength(1);
  });
});

// live-service could not read a captioned video's captions: its title and description are used, and whether it has
// captions is unknown, so nothing may ever download or bill it.
describe('a video whose captions could not be read', () => {
  const unread = (h: ReturnType<typeof setup>, canonical?: string): void => {
    h.describe.mockImplementation(async (_userId: string, urls: readonly string[]) =>
      urls.map((link) => ({
        url: link,
        ok: false,
        code: MediaLinkFailureCode.TIMEOUT,
        description: description({ canonicalUrl: canonical ?? link }),
      })),
    );
  };
  const stored = (overrides: Partial<StoredMediaLink> = {}): StoredMediaLink => ({
    url: url(1),
    origin: MediaLinkOrigin.PASTED,
    platform: 'youtube',
    canonicalUrl: url(1),
    title: 'Launch day',
    description: 'We launch.',
    uploader: 'Acme',
    durationSeconds: 120,
    captionLanguage: null,
    captionSource: null,
    transcript: [],
    failureCode: MediaLinkFailureCode.TIMEOUT,
    captionsUnread: true,
    ...overrides,
  });

  it('keeps the title and description and never downloads, even for a visual question', async () => {
    const h = setup([1]);
    unread(h);

    const result = await h.manager.prepare(turn(`what colour is the car? ${url(1)}`));

    expect(result.links).toEqual([
      expect.objectContaining({
        title: 'Launch day',
        description: 'We launch.',
        transcript: [],
        failureCode: MediaLinkFailureCode.TIMEOUT,
        captionsUnread: true,
      }),
    ]);
    expect(result.fileIds).toEqual([]);
    expect(h.askPlanner).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(narrated(h.append)).toEqual([NarrationKind.MEDIA_LINK_FAILED]);
  });

  it('says in the work log that only the captions failed', async () => {
    const h = setup([]);
    unread(h);

    await h.manager.prepare(turn(url(1)));

    expect(h.append).toHaveBeenCalledWith('thread-1', {
      kind: NarrationKind.MEDIA_LINK_FAILED,
      params: expect.objectContaining({ captionsUnread: 1 }),
    });
  });

  it('keeps a search-found one quietly and never downloads it', async () => {
    const h = setup([1]);
    unread(h);

    const result = await h.manager.prepare({ ...turn('launch?'), searchUrls: [url(1)] });

    expect(result.links[0]).toMatchObject({ origin: MediaLinkOrigin.SEARCH, captionsUnread: true });
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.append).not.toHaveBeenCalled();
  });

  it('still drops a search result an older live-service could only refuse', async () => {
    const h = setup([1]);
    h.describe.mockImplementation(async (_userId: string, urls: readonly string[]) =>
      urls.map((link) => ({ url: link, ok: false, code: MediaLinkFailureCode.TIMEOUT })),
    );

    const result = await h.manager.prepare({ ...turn('launch?'), searchUrls: [url(1)] });

    expect(result.links).toEqual([]);
  });

  it('is never offered to a follow-up, and is read again when pasted again', async () => {
    const followUp = setup([1]);
    await followUp.manager.prepare({ ...turn('show me the car'), known: [stored()] });
    const again = setup([]);
    await again.manager.prepare({ ...turn(url(1)), known: [stored()] });

    expect(followUp.askPlanner).not.toHaveBeenCalled();
    expect(followUp.fetch).not.toHaveBeenCalled();
    expect(again.describe).toHaveBeenCalledWith('user-1', [url(1)]);
  });

  it('keeps the file already paid for, as a normal watched video', async () => {
    const h = setup([1]);
    unread(h, url(1));
    const paid = stored({
      fileId: 'already-paid',
      failureCode: undefined,
      captionsUnread: undefined,
    });

    const result = await h.manager.prepare({ ...turn(url('other-spelling')), known: [paid] });

    expect(result.fileIds).toEqual(['already-paid']);
    expect(result.links[0]?.failureCode).toBeUndefined();
    expect(result.links[0]?.captionsUnread).toBeUndefined();
    expect(h.fetch).not.toHaveBeenCalled();
  });
});
