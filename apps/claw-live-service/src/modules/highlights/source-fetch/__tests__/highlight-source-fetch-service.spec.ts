import { HighlightErrorCode } from '@claw/shared-types';
import { Logger } from '@nestjs/common';

import { HighlightSourceFetchError } from '../errors/highlight-source-fetch.error';
import { HighlightSourceFetchPauseService } from '../services/highlight-source-fetch-pause.service';
import { HighlightSourceFetchService } from '../services/highlight-source-fetch.service';
import type { HighlightSourceFetchFacts } from '../types/highlight-source-fetch.types';
import {
  FETCH_TOKEN,
  LINK_URL,
  VIDEO_ID,
  WATCH_URL,
} from './support/highlight-source-fetch-fixtures';

const SETTINGS = {
  apiToken: FETCH_TOKEN,
  quality: 720,
  maxAttemptsPerJob: 2,
  maxCallsPerDay: 300,
  requestTimeoutMs: 120_000,
} as const;

const FACTS: HighlightSourceFetchFacts = {
  videoId: VIDEO_ID,
  title: 'Me at the zoo',
  durationMs: 19_000,
  isLive: false,
  isPrivate: false,
  width: 1280,
  height: 720,
  reportedBytes: 5_000_000,
};

const LINK = { url: LINK_URL, extension: 'mp4', height: 720 };

type Setup = {
  config?: { settings?: unknown; admit?: boolean | Error };
  policy?: { youtubeDownloadEnabled?: boolean; maxSourceHeight?: number } | Error;
};

function build({ config = {}, policy = {} }: Setup = {}) {
  const fakeConfig = {
    settings: vi.fn().mockResolvedValue('settings' in config ? config.settings : SETTINGS),
    admitCall: vi.fn().mockImplementation(() => {
      const admit = config.admit ?? true;
      return admit instanceof Error ? Promise.reject(admit) : Promise.resolve(admit);
    }),
  };
  const client = {
    facts: vi.fn().mockResolvedValue(FACTS),
    downloadLink: vi.fn().mockResolvedValue(LINK),
  };
  const fakePolicy = {
    active: vi
      .fn()
      .mockImplementation(() =>
        policy instanceof Error
          ? Promise.reject(policy)
          : Promise.resolve({ version: 1, config: { maxSourceHeight: 1080, ...policy } }),
      ),
  };
  const rabbit = { publishConfirmed: vi.fn().mockResolvedValue(undefined) };
  const pauses = new HighlightSourceFetchPauseService(rabbit as never);
  const service = new HighlightSourceFetchService(
    fakeConfig as never,
    client as never,
    fakePolicy as never,
    pauses,
  );
  return { service, fakeConfig, client, pauses, rabbit };
}

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isReady', () => {
  it('is true with settings and a policy that allows YouTube downloads (also when the switch is unset)', async () => {
    expect(await build().service.isReady()).toBe(true);
    expect(await build({ policy: { youtubeDownloadEnabled: true } }).service.isReady()).toBe(true);
  });

  it('is false when the feature is off or has no key', async () => {
    expect(await build({ config: { settings: null } }).service.isReady()).toBe(false);
  });

  it('is false when the policy switches YouTube off or cannot be read', async () => {
    expect(await build({ policy: { youtubeDownloadEnabled: false } }).service.isReady()).toBe(
      false,
    );
    expect(await build({ policy: new Error('db down') }).service.isReady()).toBe(false);
  });
});

describe('factsFor', () => {
  it('asks the vendor and returns the facts, counting one facts call', async () => {
    const { service, fakeConfig, client } = build();
    expect(await service.factsFor(WATCH_URL, 3600)).toEqual({
      durationMs: 19_000,
      title: 'Me at the zoo',
      width: 1280,
      height: 720,
      reportedBytes: 5_000_000,
    });
    expect(fakeConfig.admitCall).toHaveBeenCalledWith('facts', 300);
    expect(client.facts).toHaveBeenCalledWith(FETCH_TOKEN, WATCH_URL, 120_000, undefined, 720);
  });

  it('asks for the size at the quality in force: the lower of the setting and the policy height', async () => {
    const { service, client } = build({ policy: { maxSourceHeight: 480 } });
    await service.factsFor(WATCH_URL, 3600);
    expect(client.facts.mock.calls[0]![4]).toBe(480);
  });

  it('passes the caller signal on', async () => {
    const { service, client } = build();
    const signal = new AbortController().signal;
    await service.factsFor(WATCH_URL, 3600, signal);
    expect(client.facts.mock.calls[0]![3]).toBe(signal);
  });

  it.each([
    ['a link that is not YouTube', 'https://vimeo.com/76979871'],
    ['a YouTube address with no video', 'https://www.youtube.com/@channel'],
    ['text that is no address', 'nope'],
  ])('is null for %s, without a paid call', async (_name, url) => {
    const { service, fakeConfig, client } = build();
    expect(await service.factsFor(url, 3600)).toBeNull();
    expect(fakeConfig.admitCall).not.toHaveBeenCalled();
    expect(client.facts).not.toHaveBeenCalled();
  });

  it('is null while the policy switches YouTube off, and counts no call', async () => {
    const { service, fakeConfig, client } = build({ policy: { youtubeDownloadEnabled: false } });
    expect(await service.factsFor(WATCH_URL, 3600)).toBeNull();
    expect(fakeConfig.admitCall).not.toHaveBeenCalled();
    expect(client.facts).not.toHaveBeenCalled();
  });

  it('is null when the policy cannot be read', async () => {
    const { service, client } = build({ policy: new Error('db down') });
    expect(await service.factsFor(WATCH_URL, 3600)).toBeNull();
    expect(client.facts).not.toHaveBeenCalled();
  });

  it('is null when the feature is off or has no key', async () => {
    const { service, fakeConfig, client } = build({ config: { settings: null } });
    expect(await service.factsFor(WATCH_URL, 3600)).toBeNull();
    expect(fakeConfig.admitCall).not.toHaveBeenCalled();
    expect(client.facts).not.toHaveBeenCalled();
  });

  it('is null when the daily cap is spent or the counter cannot be read', async () => {
    for (const admit of [false, new Error('redis down')]) {
      const { service, client } = build({ config: { admit } });
      expect(await service.factsFor(WATCH_URL, 3600)).toBeNull();
      expect(client.facts).not.toHaveBeenCalled();
    }
  });

  it('is null, and counts nothing, when the policy height is below the lowest quality', async () => {
    const { service, fakeConfig } = build({ policy: { maxSourceHeight: 240 } });
    expect(await service.factsFor(WATCH_URL, 3600)).toBeNull();
    expect(fakeConfig.admitCall).not.toHaveBeenCalled();
  });

  it('is null for every vendor failure, never an error', async () => {
    for (const failure of ['REJECTED', 'UNREACHABLE', 'NO_RESULT'] as const) {
      const { service, client } = build();
      client.facts.mockRejectedValue(new HighlightSourceFetchError(failure));
      expect(await service.factsFor(WATCH_URL, 3600)).toBeNull();
    }
    const { service, client } = build();
    client.facts.mockRejectedValue(new TypeError('bug'));
    expect(await service.factsFor(WATCH_URL, 3600)).toBeNull();
  });

  it('refuses another video with UNSUPPORTED', async () => {
    const { service, client } = build();
    client.facts.mockResolvedValue({ ...FACTS, videoId: 'AAAAAAAAAAA' });
    await expect(service.factsFor(WATCH_URL, 3600)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
  });

  it('refuses a live stream, a private video and a too long one with their own codes', async () => {
    const cases = [
      [{ isLive: true }, HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE],
      [{ isPrivate: true }, HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED],
      [{ durationMs: 3_600_001 }, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG],
    ] as const;
    for (const [patch, code] of cases) {
      const { service, client } = build();
      client.facts.mockResolvedValue({ ...FACTS, ...patch });
      await expect(service.factsFor(WATCH_URL, 3600)).rejects.toMatchObject({ code });
    }
  });

  it('accepts a length exactly at the limit', async () => {
    const { service, client } = build();
    client.facts.mockResolvedValue({ ...FACTS, durationMs: 3_600_000 });
    expect(await service.factsFor(WATCH_URL, 3600)).toMatchObject({ durationMs: 3_600_000 });
  });
});

describe('linkFor', () => {
  it('asks for the quality in force and counts one link call', async () => {
    const { service, fakeConfig, client } = build();
    expect(await service.linkFor(WATCH_URL, 1080)).toEqual(LINK);
    expect(fakeConfig.admitCall).toHaveBeenCalledWith('link', 300);
    expect(client.downloadLink).toHaveBeenCalledWith(
      FETCH_TOKEN,
      WATCH_URL,
      720,
      120_000,
      undefined,
    );
  });

  it('is capped by the ceiling the gateway gives, and by the policy height', async () => {
    const lower = build();
    await lower.service.linkFor(WATCH_URL, 480);
    expect(lower.client.downloadLink.mock.calls[0]![2]).toBe(480);
    const policy = build({ policy: { maxSourceHeight: 360 } });
    await policy.service.linkFor(WATCH_URL, 1080);
    expect(policy.client.downloadLink.mock.calls[0]![2]).toBe(360);
  });

  it('is null when the ceiling is below the lowest quality', async () => {
    const { service, fakeConfig } = build();
    expect(await service.linkFor(WATCH_URL, 359)).toBeNull();
    expect(fakeConfig.admitCall).not.toHaveBeenCalled();
  });

  it('is null for a non YouTube link, an off feature, a switched off policy and a spent cap', async () => {
    expect(await build().service.linkFor('https://vimeo.com/76979871', 720)).toBeNull();
    expect(await build({ config: { settings: null } }).service.linkFor(WATCH_URL, 720)).toBeNull();
    expect(
      await build({ policy: { youtubeDownloadEnabled: false } }).service.linkFor(WATCH_URL, 720),
    ).toBeNull();
    const spent = build({ config: { admit: false } });
    expect(await spent.service.linkFor(WATCH_URL, 720)).toBeNull();
    expect(spent.client.downloadLink).not.toHaveBeenCalled();
  });

  it('is null for a vendor failure, including a link for another video', async () => {
    const { service, client } = build();
    client.downloadLink.mockRejectedValue(new HighlightSourceFetchError('NO_RESULT'));
    expect(await service.linkFor(WATCH_URL, 720)).toBeNull();
  });
});

describe('a vendor plan limit', () => {
  const ask = (service: HighlightSourceFetchService) => service.factsFor(WATCH_URL, 3600);

  it('stops paying for that call kind until tomorrow and tells the admins once', async () => {
    const { service, client, fakeConfig, rabbit } = build();
    client.facts.mockRejectedValue(new HighlightSourceFetchError('PLAN_LIMIT'));
    expect(await ask(service)).toBeNull();
    expect(await ask(service)).toBeNull();
    expect(client.facts).toHaveBeenCalledTimes(1);
    expect(fakeConfig.admitCall).toHaveBeenCalledTimes(1);
    expect(rabbit.publishConfirmed).toHaveBeenCalledTimes(1);
    expect(rabbit.publishConfirmed.mock.calls[0]![1]).toMatchObject({
      audience: 'ADMINS',
      kind: 'HIGHLIGHT_SOURCE_FETCH_LIMITED',
      userId: '',
    });
    // The other actor has its own limit.
    expect(await service.linkFor(WATCH_URL, 1080)).toEqual(LINK);
  });

  it('asks again on the next UTC day and after an admin clears it', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00Z') });
    const { service, client, pauses } = build();
    client.facts.mockRejectedValueOnce(new HighlightSourceFetchError('PLAN_LIMIT'));
    await ask(service);
    pauses.clear();
    expect(await ask(service)).not.toBeNull();
    client.facts.mockRejectedValueOnce(new HighlightSourceFetchError('PLAN_LIMIT'));
    await ask(service);
    vi.setSystemTime(new Date('2026-12-26T00:00:01Z'));
    expect(await ask(service)).not.toBeNull();
    vi.useRealTimers();
  });

  it('still pauses when the notice cannot be sent', async () => {
    const { service, client, rabbit } = build();
    rabbit.publishConfirmed.mockRejectedValue(new Error('down'));
    client.facts.mockRejectedValue(new HighlightSourceFetchError('PLAN_LIMIT'));
    expect(await ask(service)).toBeNull();
    expect(await ask(service)).toBeNull();
    expect(client.facts).toHaveBeenCalledTimes(1);
  });
});
