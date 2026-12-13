// The link check's paid fallback (ADR-302): only after our own read of a YouTube link was refused,
// only in probeDetailed (the API role), never for the worker's inspect, never with the switch off.

import { HighlightErrorCode } from '@claw/shared-types';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { jwtSecret: () => 'j'.repeat(40) },
}));

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightSourceProbeService } from '../services/highlight-source-probe.service';

const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const VIMEO = 'https://vimeo.com/76979871';

const BLOCKED = HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED;
const FACTS = {
  durationMs: 19_000,
  title: 'Me at the zoo',
  width: 1280,
  height: 720,
  reportedBytes: 5_000_000,
};

type Setup = { cache?: boolean };

function build({ cache = true }: Setup = {}) {
  const runner = { read: vi.fn().mockRejectedValue(new HighlightError(BLOCKED)) };
  const fallback = { factsFor: vi.fn().mockResolvedValue(FACTS) };
  const store = {
    read: vi.fn().mockResolvedValue(null),
    storeFacts: vi.fn().mockResolvedValue(undefined),
    storeFailure: vi.fn().mockResolvedValue(undefined),
  };
  const service = new HighlightSourceProbeService(
    { follow: (value: unknown) => Promise.resolve(value) } as never,
    runner as never,
    cache ? (store as never) : undefined,
    fallback as never,
  );
  const probe = (url = YOUTUBE, extra: Record<string, unknown> = {}) =>
    service.probeDetailed({ userId: 'u', url, maxSeconds: 600, deniedPlatforms: [], ...extra });
  return { service, runner, fallback, store, probe };
}

describe('when our own read of a YouTube link is refused', () => {
  it.each([
    HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
  ])('%s: the fallback facts are used and remembered', async (code) => {
    const { runner, fallback, store, probe } = build();
    runner.read.mockRejectedValue(new HighlightError(code));
    const result = await probe();
    expect(fallback.factsFor).toHaveBeenCalledWith(YOUTUBE, 600, undefined);
    expect(result.probe).toMatchObject({ durationMs: 19_000, title: 'Me at the zoo', height: 720 });
    expect(store.storeFacts).toHaveBeenCalledTimes(1);
    expect(store.storeFacts.mock.calls[0]![1]).toEqual(FACTS);
    expect(store.storeFailure).not.toHaveBeenCalled();
  });

  it('prices the estimate from the fallback facts like any other facts', async () => {
    const { probe } = build();
    expect((await probe()).estimatedBytes).toBeGreaterThanOrEqual(BigInt(FACTS.reportedBytes));
  });

  it('a repeat within the cache window pays nothing: the remembered facts answer', async () => {
    const { runner, fallback, store, probe } = build();
    await probe();
    store.read.mockResolvedValue({ ok: true, facts: FACTS });
    await probe();
    expect(runner.read).toHaveBeenCalledTimes(1);
    expect(fallback.factsFor).toHaveBeenCalledTimes(1);
  });

  it('the fallback gets the caller signal', async () => {
    const { fallback, probe } = build();
    const signal = new AbortController().signal;
    await probe(YOUTUBE, { signal });
    expect(fallback.factsFor).toHaveBeenCalledWith(YOUTUBE, 600, signal);
  });

  it('works with no cache at all', async () => {
    const { fallback, probe } = build({ cache: false });
    const result = await probe();
    expect(fallback.factsFor).toHaveBeenCalledTimes(1);
    expect(result.probe.durationMs).toBe(19_000);
  });

  it('a null answer rethrows the ORIGINAL error and remembers the failure', async () => {
    const { runner, fallback, store, probe } = build();
    const original = new HighlightError(BLOCKED);
    runner.read.mockRejectedValue(original);
    fallback.factsFor.mockResolvedValue(null);
    await expect(probe()).rejects.toBe(original);
    expect(store.storeFacts).not.toHaveBeenCalled();
    expect(store.storeFailure).toHaveBeenCalledWith(expect.any(String), BLOCKED);
  });

  it('a definite answer of the fallback (live) is thrown as it is', async () => {
    const { fallback, probe } = build();
    fallback.factsFor.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE),
    );
    await expect(probe()).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE,
    });
  });

  it('a remembered refusal still goes to the fallback, and its facts replace the refusal', async () => {
    const { runner, fallback, store, probe } = build();
    store.read.mockResolvedValue({ ok: false, code: BLOCKED });
    const result = await probe();
    expect(runner.read).not.toHaveBeenCalled();
    expect(fallback.factsFor).toHaveBeenCalledTimes(1);
    expect(result.probe.durationMs).toBe(19_000);
    expect(store.storeFacts).toHaveBeenCalledTimes(1);
  });

  it('a remembered refusal with a null fallback answer is that refusal', async () => {
    const { fallback, store, probe } = build();
    store.read.mockResolvedValue({ ok: false, code: BLOCKED });
    fallback.factsFor.mockResolvedValue(null);
    await expect(probe()).rejects.toMatchObject({ code: BLOCKED });
    expect(store.storeFacts).not.toHaveBeenCalled();
  });

  it('a remembered refusal of another kind is not sent to the fallback', async () => {
    const { fallback, store, probe } = build();
    store.read.mockResolvedValue({
      ok: false,
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
    });
    await expect(probe()).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
    });
    expect(fallback.factsFor).not.toHaveBeenCalled();
  });
});

describe('when the fallback must not be asked', () => {
  it('a link that is not YouTube', async () => {
    const { fallback, probe } = build();
    await expect(probe(VIMEO)).rejects.toMatchObject({ code: BLOCKED });
    expect(fallback.factsFor).not.toHaveBeenCalled();
  });

  it('the YouTube switch is off (youtubeBlocked)', async () => {
    const { fallback, store, probe } = build();
    await expect(probe(YOUTUBE, { youtubeBlocked: true })).rejects.toMatchObject({ code: BLOCKED });
    expect(fallback.factsFor).not.toHaveBeenCalled();
    expect(store.read).not.toHaveBeenCalled();
  });

  it.each([
    HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
    HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
  ])('our own error %s is not a refusal of our server', async (code) => {
    const { runner, fallback, probe } = build();
    runner.read.mockRejectedValue(new HighlightError(code));
    await expect(probe()).rejects.toMatchObject({ code });
    expect(fallback.factsFor).not.toHaveBeenCalled();
  });

  it('an error that is not a HighlightError', async () => {
    const { runner, fallback, probe } = build();
    runner.read.mockRejectedValue(new Error('boom'));
    await expect(probe()).rejects.toThrow('boom');
    expect(fallback.factsFor).not.toHaveBeenCalled();
  });

  it('the worker check (inspect) never asks the fallback', async () => {
    const { fallback, store, service } = build();
    await expect(
      service.inspect({ userId: 'u', url: YOUTUBE, maxSeconds: 600, deniedPlatforms: [] }),
    ).rejects.toMatchObject({ code: BLOCKED });
    expect(fallback.factsFor).not.toHaveBeenCalled();
    expect(store.read).not.toHaveBeenCalled();
  });

  it('no fallback is provided (the worker role): the original error', async () => {
    const runner = { read: vi.fn().mockRejectedValue(new HighlightError(BLOCKED)) };
    const bare = new HighlightSourceProbeService(
      { follow: (value: unknown) => Promise.resolve(value) } as never,
      runner as never,
    );
    await expect(
      bare.probeDetailed({ userId: 'u', url: YOUTUBE, maxSeconds: 600, deniedPlatforms: [] }),
    ).rejects.toMatchObject({ code: BLOCKED });
  });
});
