// The patient link check: retry timing (fake timers), the short cache (hit, miss, expiry, no link in
// the key, bad values), single flight, and the error mapping the UI reads. Only yt-dlp's process, the
// egress guard and Redis are fakes. Nothing here changes a request: it only waits or asks less.

import { createHash } from 'node:crypto';

import { HighlightErrorCode } from '@claw/shared-types';

import type * as ProcessModule from '../../../../common/utilities/process.utility';

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../../../../common/utilities/process.utility', async (original) => ({
  ...(await original<typeof ProcessModule>()),
  runBoundedProcess: run,
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { jwtSecret: () => 'j'.repeat(40) },
}));

import { BoundedProcessError } from '../../../../common/utilities/process.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_PROBE_CACHE_KEY_PREFIX,
  HIGHLIGHT_PROBE_FACTS_CACHE_SECONDS,
  HIGHLIGHT_PROBE_FAILURE_CACHE_SECONDS,
  HIGHLIGHT_PROBE_RETRY_WAITS_MS,
} from '../constants/highlight-probe-resilience.constants';
import { HighlightProbeRunnerManager } from '../managers/highlight-probe-runner.manager';
import { HighlightProbeCacheRepository } from '../repositories/highlight-probe-cache.repository';
import { HighlightSourceProbeService } from '../services/highlight-source-probe.service';
import {
  highlightProbeRetryFits,
  highlightProbeRetryWaitMs,
  isHighlightProbeRetryable,
  waitForHighlightProbeRetry,
} from '../utilities/highlight-probe-retry.utility';
import { highlightYtdlpErrorCode } from '../utilities/highlight-ytdlp-error.utility';

const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const VIMEO = 'https://vimeo.com/76979871';
const BOT_CHECK = "ERROR: [youtube] jNQXAC9IVRw: Sign in to confirm you're not a bot";
const OK_LINE = JSON.stringify({
  duration: 19,
  live_status: 'not_live',
  vcodec: 'avc1',
  title: 'T',
});

const egress = {
  openRun: vi.fn(() =>
    Promise.resolve({
      url: 'http://127.0.0.1:9',
      stats: () => ({ refused: { INTERNAL: 0 } }),
      close: () => Promise.resolve(),
    }),
  ),
};
const done = (stdout = '', exitCode = 0) => ({
  exitCode,
  stdout: Buffer.from(stdout),
  stderrTail: '',
});

/** A yt-dlp that answers with a bot check on every client. */
function botCheck(): void {
  run.mockImplementation((_binary, _args, options) => {
    options.onStderrLine(BOT_CHECK);
    return Promise.resolve(done('', 1));
  });
}

beforeEach(() => {
  run.mockReset();
  egress.openRun.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('retry timing', () => {
  it('waits about 4 s then about 12 s, jittered by 25% at most, and then stops', () => {
    expect(highlightProbeRetryWaitMs(0, () => 0)).toBe(3000);
    expect(highlightProbeRetryWaitMs(0, () => 0.5)).toBe(4000);
    expect(highlightProbeRetryWaitMs(0, () => 0.999999)).toBe(5000);
    expect(highlightProbeRetryWaitMs(1, () => 0)).toBe(9000);
    expect(highlightProbeRetryWaitMs(1, () => 0.999999)).toBe(15_000);
    expect(highlightProbeRetryWaitMs(2, () => 0.5)).toBeNull();
    expect(HIGHLIGHT_PROBE_RETRY_WAITS_MS).toHaveLength(2);
  });

  it('never waits less than three quarters of the base, whatever the random source says', () => {
    for (let index = 0; index < 200; index += 1) {
      const wait = highlightProbeRetryWaitMs(0, Math.random) ?? 0;
      expect(wait).toBeGreaterThanOrEqual(3000);
      expect(wait).toBeLessThanOrEqual(5000);
    }
  });

  it('retries a timeout anywhere and a YouTube block only on YouTube', () => {
    const timeout = HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT;
    const blocked = HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED;
    expect(isHighlightProbeRetryable(YOUTUBE, timeout)).toBe(true);
    expect(isHighlightProbeRetryable(VIMEO, timeout)).toBe(true);
    expect(isHighlightProbeRetryable(YOUTUBE, blocked)).toBe(true);
    expect(isHighlightProbeRetryable(VIMEO, blocked)).toBe(false);
    for (const final of [
      HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
      HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
      HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED,
      HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    ]) {
      expect(isHighlightProbeRetryable(YOUTUBE, final)).toBe(false);
    }
  });

  it('starts a retry only when the wait and a useful attempt fit in the budget', () => {
    expect(highlightProbeRetryFits(30_000, 12_000)).toBe(true);
    expect(highlightProbeRetryFits(22_000, 12_000)).toBe(true);
    expect(highlightProbeRetryFits(21_999, 12_000)).toBe(false);
  });

  it('a wait ends early, and false, when the caller aborts', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const waited = waitForHighlightProbeRetry(10_000, controller.signal);
    await vi.advanceTimersByTimeAsync(1000);
    controller.abort();
    await expect(waited).resolves.toBe(false);
    await expect(waitForHighlightProbeRetry(5, controller.signal)).resolves.toBe(false);
    const full = waitForHighlightProbeRetry(4000);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(full).resolves.toBe(true);
  });
});

describe('probe runner retries', () => {
  const runner = () => new HighlightProbeRunnerManager(egress as never);

  it('asks again after a bot check and returns what the second ask learns', async () => {
    vi.useFakeTimers();
    let answers = 0;
    run.mockImplementation((_binary, _args, options) => {
      answers += 1;
      // The first attempt tries three player clients, all blocked; the next attempt succeeds.
      if (answers <= 3) {
        options.onStderrLine(BOT_CHECK);
        return Promise.resolve(done('', 1));
      }
      return Promise.resolve(done(`${OK_LINE}\n`));
    });
    const started = Date.now();
    const result = runner().read(YOUTUBE, 600);
    await vi.advanceTimersByTimeAsync(2999);
    expect(run).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(2100);
    await expect(result).resolves.toMatchObject({ durationMs: 19_000 });
    expect(run).toHaveBeenCalledTimes(4);
    expect(Date.now() - started).toBeGreaterThanOrEqual(3000);
  });

  it('never runs two attempts at once and waits at least 3 s, then at least 9 s', async () => {
    vi.useFakeTimers();
    let active = 0;
    let overlap = false;
    const starts: number[] = [];
    run.mockImplementation(async (_binary, _args, options) => {
      active += 1;
      overlap = overlap || active > 1;
      starts.push(Date.now());
      options.onStderrLine(BOT_CHECK);
      await Promise.resolve();
      active -= 1;
      return done('', 1);
    });
    const outcome = expect(runner().read(YOUTUBE, 600)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await outcome;
    expect(overlap).toBe(false);
    // Three attempts (the first and two retries), three player clients each.
    expect(run).toHaveBeenCalledTimes(9);
    const attemptStarts = [starts[0]!, starts[3]!, starts[6]!];
    expect(attemptStarts[1]! - attemptStarts[0]!).toBeGreaterThanOrEqual(3000);
    expect(attemptStarts[2]! - attemptStarts[1]!).toBeGreaterThanOrEqual(9000);
  });

  it('retries a timeout twice and then answers with the timeout code', async () => {
    vi.useFakeTimers();
    run.mockRejectedValue(new BoundedProcessError('PROCESS_TIMEOUT'));
    const outcome = expect(runner().read(VIMEO, 60)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await outcome;
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('does not retry another site that answers 403, a rate limit or a missing video', async () => {
    for (const [line, code] of [
      ['ERROR: HTTP Error 403: Forbidden', HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED],
      [
        'ERROR: HTTP Error 429: Too Many Requests',
        HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
      ],
      ['ERROR: Video unavailable', HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND],
    ] as const) {
      run.mockReset();
      run.mockImplementation((_binary, _args, options) => {
        options.onStderrLine(line);
        return Promise.resolve(done('', 1));
      });
      await expect(runner().read(VIMEO, 60)).rejects.toThrow(code);
      expect(run).toHaveBeenCalledTimes(1);
    }
  });

  it('does not retry a video that is too long or a refused platform answer', async () => {
    run.mockResolvedValue(done(`${OK_LINE}\n`));
    await expect(runner().read(YOUTUBE, 10)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    );
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('stops waiting when the caller aborts, and keeps that an abort', async () => {
    vi.useFakeTimers();
    botCheck();
    const controller = new AbortController();
    const outcome = expect(runner().read(YOUTUBE, 600, controller.signal)).rejects.toMatchObject({
      code: 'PROCESS_ABORTED',
    });
    await vi.advanceTimersByTimeAsync(1000);
    controller.abort();
    await vi.advanceTimersByTimeAsync(10);
    await outcome;
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('keeps one probe inside the 55 s budget even when every attempt times out slowly', async () => {
    vi.useFakeTimers();
    const started = Date.now();
    let endedAt = 0;
    run.mockImplementation(
      (_binary, _args, options) =>
        new Promise((_resolve, reject) => {
          setTimeout(() => {
            endedAt = Date.now();
            reject(new BoundedProcessError('PROCESS_TIMEOUT'));
          }, options.timeoutMs);
        }),
    );
    const outcome = expect(runner().read(VIMEO, 60)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
    );
    await vi.advanceTimersByTimeAsync(120_000);
    await outcome;
    // 45 s first attempt; a 4 s wait would leave 6 s, under the 10 s a retry needs: no retry.
    expect(run).toHaveBeenCalledTimes(1);
    expect(endedAt - started).toBeLessThanOrEqual(45_000);
  });

  it('a first attempt that fails fast leaves room for a shorter second attempt, never past 55 s', async () => {
    vi.useFakeTimers();
    const started = Date.now();
    const ends: number[] = [];
    let calls = 0;
    run.mockImplementation((_binary, _args, options) => {
      calls += 1;
      if (calls === 1) return Promise.reject(new BoundedProcessError('PROCESS_TIMEOUT'));
      return new Promise((_resolve, reject) => {
        setTimeout(() => {
          ends.push(Date.now() - started);
          reject(new BoundedProcessError('PROCESS_TIMEOUT'));
        }, options.timeoutMs);
      });
    });
    const outcome = expect(runner().read(VIMEO, 60)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
    );
    await vi.advanceTimersByTimeAsync(200_000);
    await outcome;
    expect(ends.length).toBeGreaterThan(0);
    for (const end of ends) expect(end).toBeLessThanOrEqual(55_000);
  });

  it('logs the error category and never the link or the id', async () => {
    const logs: string[] = [];
    const manager = runner();
    const logger = (manager as unknown as { logger: { warn: (m: string) => void } }).logger;
    logger.warn = (message: string) => logs.push(message);
    run.mockImplementation((_binary, _args, options) => {
      options.onStderrLine('ERROR: HTTP Error 403: Forbidden jNQXAC9IVRw');
      return Promise.resolve(done('', 1));
    });
    await expect(manager.read(VIMEO, 60)).rejects.toBeInstanceOf(HighlightError);
    expect(logs.join('\n')).toContain('(forbidden)');
    expect(logs.join('\n')).not.toContain('76979871');
    expect(logs.join('\n')).not.toContain('jNQXAC9IVRw');
  });
});

describe('error mapping stays what the UI reads', () => {
  it.each([
    [YOUTUBE, [BOT_CHECK], HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED],
    [
      YOUTUBE,
      ['ERROR: Requested format is not available'],
      HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
    ],
    [YOUTUBE, ['ERROR: The read operation timed out'], HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT],
    [
      VIMEO,
      ['ERROR: HTTP Error 403: Forbidden'],
      HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
    ],
  ])('%s %j is %s', (url, lines, code) => {
    expect(highlightYtdlpErrorCode(url, lines)).toBe(code);
  });
});

/** A Redis that keeps values and honours EX against a clock the test moves. */
function fakeRedis() {
  const values = new Map<string, { value: string; until: number }>();
  const sets: { key: string; seconds: number }[] = [];
  const state = { down: false, hang: false };
  return {
    values,
    sets,
    state,
    redis: {
      get: vi.fn((key: string) => {
        if (state.hang) return new Promise(() => {});
        if (state.down) return Promise.reject(new Error('down'));
        const found = values.get(key);
        return Promise.resolve(
          found !== undefined && found.until > Date.now() ? found.value : null,
        );
      }),
      set: vi.fn((key: string, value: string, _ex: string, seconds: number) => {
        if (state.down) return Promise.reject(new Error('down'));
        sets.push({ key, seconds });
        values.set(key, { value, until: Date.now() + seconds * 1000 });
        return Promise.resolve('OK');
      }),
    },
  };
}

describe('the short cache', () => {
  const runner = { read: vi.fn() };
  const facts = {
    durationMs: 19_000,
    title: 'Me at the zoo',
    width: 320,
    height: 240,
    reportedBytes: 1_000_000,
  };
  let fake: ReturnType<typeof fakeRedis>;
  let service: HighlightSourceProbeService;

  const probe = (url = YOUTUBE, maxSeconds = 600) =>
    service.probeDetailed({ userId: 'alice', url, maxSeconds, deniedPlatforms: [] });

  beforeEach(() => {
    vi.useFakeTimers();
    runner.read.mockReset();
    runner.read.mockResolvedValue(facts);
    fake = fakeRedis();
    service = new HighlightSourceProbeService(
      { follow: (value: unknown) => Promise.resolve(value) } as never,
      runner as never,
      new HighlightProbeCacheRepository(fake.redis as never),
    );
  });

  it('asks the site once for repeated clicks, and signs a fresh token for each user', async () => {
    const first = await probe();
    const second = await service.probeDetailed({
      userId: 'bob',
      url: YOUTUBE,
      maxSeconds: 600,
      deniedPlatforms: [],
    });
    expect(runner.read).toHaveBeenCalledTimes(1);
    expect(second.probe.title).toBe('Me at the zoo');
    expect(second.probe.probeToken).not.toBe(first.probe.probeToken);
    expect(service.readProbeToken(second.probe.probeToken, 'bob')).not.toBeNull();
    expect(service.readProbeToken(second.probe.probeToken, 'alice')).toBeNull();
  });

  it('keys by the hashed video id: no link, no raw id, one key shape', async () => {
    await probe();
    await probe(VIMEO);
    const keys = fake.sets.map((entry) => entry.key);
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(key.startsWith(HIGHLIGHT_PROBE_CACHE_KEY_PREFIX)).toBe(true);
      expect(key.slice(HIGHLIGHT_PROBE_CACHE_KEY_PREFIX.length)).toMatch(/^[0-9a-f]{64}$/u);
      expect(key).not.toContain('youtube');
      expect(key).not.toContain('jNQXAC9IVRw');
      expect(key).not.toContain('76979871');
    }
    const identity = createHash('sha256').update('YOUTUBE:jNQXAC9IVRw').digest('hex');
    expect(keys[0]).toBe(`${HIGHLIGHT_PROBE_CACHE_KEY_PREFIX}${identity}`);
    // The stored value holds facts only: never the link.
    for (const { value } of fake.values.values()) expect(value).not.toMatch(/youtube|https?:/iu);
  });

  it('shares a video between its link shapes (one canonical id, one key)', async () => {
    await probe('https://youtu.be/jNQXAC9IVRw');
    await probe(YOUTUBE);
    expect(runner.read).toHaveBeenCalledTimes(1);
  });

  it('forgets facts after 10 minutes and a failure after 2', async () => {
    await probe();
    expect(fake.sets[0]!.seconds).toBe(HIGHLIGHT_PROBE_FACTS_CACHE_SECONDS);
    await vi.advanceTimersByTimeAsync(599_000);
    await probe();
    expect(runner.read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    await probe();
    expect(runner.read).toHaveBeenCalledTimes(2);

    runner.read.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED),
    );
    await probe(VIMEO).catch(() => null);
    expect(fake.sets.at(-1)!.seconds).toBe(HIGHLIGHT_PROBE_FAILURE_CACHE_SECONDS);
    await vi.advanceTimersByTimeAsync(119_000);
    await expect(probe(VIMEO)).rejects.toMatchObject({ code: 'HIGHLIGHT_SOURCE_SERVER_BLOCKED' });
    expect(runner.read).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(2000);
    runner.read.mockResolvedValue(facts);
    await expect(probe(VIMEO)).resolves.toBeDefined();
    expect(runner.read).toHaveBeenCalledTimes(4);
  });

  it('answers a remembered failure with the same code and asks nobody', async () => {
    runner.read.mockRejectedValue(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT));
    await expect(probe()).rejects.toMatchObject({ code: 'HIGHLIGHT_SOURCE_TIMEOUT' });
    await expect(probe()).rejects.toMatchObject({ code: 'HIGHLIGHT_SOURCE_TIMEOUT' });
    await expect(probe('https://youtu.be/jNQXAC9IVRw')).rejects.toMatchObject({
      code: 'HIGHLIGHT_SOURCE_TIMEOUT',
    });
    expect(runner.read).toHaveBeenCalledTimes(1);
  });

  it('never remembers what belongs to the caller: length, capacity, an abort', async () => {
    for (const error of [
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG),
      new HighlightError(HighlightErrorCode.HIGHLIGHT_CAPACITY),
      new BoundedProcessError('PROCESS_ABORTED'),
    ]) {
      runner.read.mockReset();
      runner.read.mockRejectedValue(error);
      await expect(probe()).rejects.toBe(error);
      await expect(probe()).rejects.toBe(error);
      expect(runner.read).toHaveBeenCalledTimes(2);
    }
    expect(fake.sets).toHaveLength(0);
  });

  it('checks the caller length again on a remembered answer', async () => {
    await probe(YOUTUBE, 600);
    await expect(probe(YOUTUBE, 10)).rejects.toMatchObject({ code: 'HIGHLIGHT_SOURCE_TOO_LONG' });
    expect(runner.read).toHaveBeenCalledTimes(1);
  });

  it('treats a missing, slow, broken or foreign cache value as a miss and never fails the probe', async () => {
    fake.state.down = true;
    await expect(probe()).resolves.toBeDefined();
    await expect(probe()).resolves.toBeDefined();
    expect(runner.read).toHaveBeenCalledTimes(2);

    fake.state.down = false;
    fake.state.hang = true;
    const slow = probe();
    await vi.advanceTimersByTimeAsync(600);
    await expect(slow).resolves.toBeDefined();
    fake.state.hang = false;

    const identity = createHash('sha256').update('YOUTUBE:jNQXAC9IVRw').digest('hex');
    runner.read.mockClear();
    for (const bad of [
      'not json',
      '{"ok":true}',
      '{"ok":false,"code":"HIGHLIGHT_SOURCE_TOO_LONG"}',
      '{"ok":true,"facts":{"durationMs":-5,"title":null,"width":null,"height":null,"reportedBytes":null}}',
    ]) {
      fake.values.set(`${HIGHLIGHT_PROBE_CACHE_KEY_PREFIX}${identity}`, {
        value: bad,
        until: Date.now() + 60_000,
      });
      await probe();
    }
    expect(runner.read).toHaveBeenCalledTimes(4);
  });

  it('runs one read for the same video and length at a time', async () => {
    let release: (value: typeof facts) => void = () => {};
    runner.read.mockReturnValue(new Promise<typeof facts>((resolve) => (release = resolve)));
    const first = probe();
    const second = probe();
    await vi.advanceTimersByTimeAsync(10);
    expect(runner.read).toHaveBeenCalledTimes(1);
    release(facts);
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(runner.read).toHaveBeenCalledTimes(1);
  });

  it('keeps the worker check fresh: inspect never reads or writes the cache', async () => {
    await service.inspect({ userId: 'u', url: YOUTUBE, maxSeconds: 600, deniedPlatforms: [] });
    await service.inspect({ userId: 'u', url: YOUTUBE, maxSeconds: 600, deniedPlatforms: [] });
    expect(runner.read).toHaveBeenCalledTimes(2);
    expect(fake.redis.get).not.toHaveBeenCalled();
    expect(fake.redis.set).not.toHaveBeenCalled();
  });

  it('works with no cache at all (the worker role)', async () => {
    const bare = new HighlightSourceProbeService(
      { follow: (value: unknown) => Promise.resolve(value) } as never,
      runner as never,
    );
    await bare.probeDetailed({ userId: 'u', url: YOUTUBE, maxSeconds: 600, deniedPlatforms: [] });
    await bare.probeDetailed({ userId: 'u', url: YOUTUBE, maxSeconds: 600, deniedPlatforms: [] });
    expect(runner.read).toHaveBeenCalledTimes(2);
  });
});
