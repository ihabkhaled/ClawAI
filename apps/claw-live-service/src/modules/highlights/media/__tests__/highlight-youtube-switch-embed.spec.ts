// The YouTube download switch (ADR-272) also covers a page that only embeds YouTube: with it off,
// yt-dlp is given no YouTube extractor at all, in the probe and in the download.

import { HighlightErrorCode } from '@claw/shared-types';

import type * as ProcessModule from '../../../../common/utilities/process.utility';

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../../../../common/utilities/process.utility', async (original) => ({
  ...(await original<typeof ProcessModule>()),
  runBoundedProcess: run,
}));

import { HighlightDownloadWatchdogManager } from '../managers/highlight-download-watchdog.manager';
import { HighlightDownloadManager } from '../managers/highlight-download.manager';
import { HighlightProbeRunnerManager } from '../managers/highlight-probe-runner.manager';
import { HighlightSourceProbeService } from '../services/highlight-source-probe.service';
import { createMediaWorld } from './support/highlight-media-world';

const STEAM = 'https://steamcommunity.com/sharedfiles/filedetails/?id=3544291945';
const NO_YOUTUBE = ['--use-extractors', 'default,-generic,-.*youtube.*'];

const egress = {
  openRun: () =>
    Promise.resolve({
      url: 'http://127.0.0.1:9',
      stats: () => ({ bytesDown: 0n, bytesUp: 0n, overflowed: false, refused: { INTERNAL: 0 } }),
      close: () => Promise.resolve(),
    }),
};

const policyWith = (youtubeDownloadEnabled?: boolean) => ({
  active: () => Promise.resolve({ version: 1, config: { youtubeDownloadEnabled } }),
});

const unreadable = { active: () => Promise.reject(new Error('db down')) };

const argsOfRun = (): string[] => run.mock.calls[0]![1] as string[];
const blocksYoutube = (args: string[]): boolean => args.join(' ').includes(NO_YOUTUBE.join(' '));

/** yt-dlp's own words when a page hands over to a YouTube extractor it was not given. */
const refusesEmbed = (line: string) =>
  run.mockImplementation((_binary, _args, options) => {
    options.onStderrLine?.(line);
    return Promise.resolve({ exitCode: 1, stdout: Buffer.from(''), stderrTail: line });
  });

const EMBED_LINES = [
  'ERROR: No suitable extractor (Youtube) found for URL 5JZZlsAdsvI',
  'ERROR: No suitable extractor (YoutubeTab) found for URL PL1234',
  'ERROR: No suitable extractor found for URL https://www.youtube.com/embed/jNQXAC9IVRw',
  'ERROR: No suitable extractor found for URL https://youtu.be/jNQXAC9IVRw',
];

beforeEach(() => {
  run.mockReset();
});

describe('probe of a page that embeds YouTube', () => {
  const runner = (policy: unknown) =>
    new HighlightProbeRunnerManager(egress as never, policy as never);

  it.each(EMBED_LINES)('says the download is off for: %s', async (line) => {
    refusesEmbed(line);
    await expect(runner(policyWith(false)).read(STEAM, 3600)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED,
    });
    expect(blocksYoutube(argsOfRun())).toBe(true);
    expect(argsOfRun().at(-1)).toBe(STEAM);
  });

  it.each([
    ['on', true],
    ['not named', undefined],
  ])('runs as before while the switch is %s', async (_name, enabled) => {
    refusesEmbed('ERROR: something else');
    await expect(runner(policyWith(enabled)).read(STEAM, 3600)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    });
    expect(blocksYoutube(argsOfRun())).toBe(false);
  });

  it('blocks YouTube when the policy cannot be read', async () => {
    refusesEmbed(EMBED_LINES[0]!);
    await expect(runner(unreadable).read(STEAM, 3600)).rejects.toBeDefined();
    expect(blocksYoutube(argsOfRun())).toBe(true);
  });
});

describe('download of a page that embeds YouTube', () => {
  let world: Awaited<ReturnType<typeof createMediaWorld>>;
  let job: string;

  beforeEach(async () => {
    world = await createMediaWorld();
    job = await world.workspace.jobDirectory('job1');
  });

  afterEach(async () => {
    await world.remove();
  });

  const download = (policy: unknown) =>
    new HighlightDownloadManager(
      world.files,
      egress as never,
      new HighlightDownloadWatchdogManager(world.files),
      policy as never,
    ).download(
      {
        watchUrl: STEAM,
        targetDirectory: job,
        maxBytes: 1000n,
        maxHeight: 1080,
        timeoutMs: 60_000,
        generation: 1,
      },
      new AbortController().signal,
      vi.fn(),
    );

  /** The world's own policy, with the switch set. */
  const policy = (youtubeDownloadEnabled: boolean) => {
    const real = world.policy as unknown as {
      active: () => Promise<{ version: number; config: Record<string, unknown> }>;
    };
    return {
      ...real,
      active: async () => {
        const active = await real.active();
        return { ...active, config: { ...active.config, youtubeDownloadEnabled } };
      },
    };
  };

  it('gives yt-dlp no YouTube extractor and fails with the switch code', async () => {
    refusesEmbed(EMBED_LINES[0]!);
    await expect(download(policy(false))).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED,
    });
    expect(blocksYoutube(argsOfRun())).toBe(true);
  });

  it('runs as before while the switch is on', async () => {
    refusesEmbed('ERROR: something else');
    await expect(download(policy(true))).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    });
    expect(blocksYoutube(argsOfRun())).toBe(false);
  });
});

describe('what was remembered while the switch was on', () => {
  it('is not answered once it is off', async () => {
    const runner = { read: vi.fn().mockRejectedValue(new Error('asked again')) };
    const cache = {
      read: vi.fn().mockResolvedValue({ ok: true, facts: { durationMs: 1000 } }),
      storeFacts: vi.fn(),
      storeFailure: vi.fn(),
    };
    const shareLinks = { follow: (resolution: unknown) => Promise.resolve(resolution) };
    const service = new HighlightSourceProbeService(
      shareLinks as never,
      runner as never,
      cache as never,
    );
    await expect(
      service.probeDetailed({
        userId: 'user-1',
        url: STEAM,
        maxSeconds: 3600,
        deniedPlatforms: [],
        youtubeBlocked: true,
      }),
    ).rejects.toThrow('asked again');
    expect(cache.read).not.toHaveBeenCalled();
  });
});
