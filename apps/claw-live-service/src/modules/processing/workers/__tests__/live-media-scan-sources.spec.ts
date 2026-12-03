/* eslint-disable security/detect-non-literal-fs-filename -- temp dirs created by the spec itself */
// Audit gap G4 (owner order 2026-12-03): the bytes of an HLS segment and of a downloaded recording are sniffed and
// scanned BEFORE they reach the disk (a segment) or ffprobe/ffmpeg (a recording). A refused or unscanned input is
// never written, never decoded and never turned into audio. Both readers get the guard as a required
// constructor argument, so a source cannot be built that skips it.

import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { runBoundedProcess } = vi.hoisted(() => ({ runBoundedProcess: vi.fn() }));
vi.mock('../../../../common/utilities/process.utility', () => ({ runBoundedProcess }));

import { LiveMode, LiveSourceKind } from '../../../../generated/prisma';
import { FILE_SCAN_STREAM_RETRY_MS } from '../../../file-scan/constants/file-scan.constants';
import { FileScanMediaClass } from '../../../file-scan/enums/file-scan-media-class.enum';
import { LiveScanRefusalReason } from '../../../file-scan/enums/live-scan-refusal-reason.enum';
import { RecordedVideoTooLargeError } from '../../../sources/errors/recorded-video-too-large.error';
import { LiveRunFatalError } from '../../errors/processing.errors';
import { LiveScanRefusalError } from '../../../file-scan/errors/live-scan-refusal.error';
import { HlsChunkSource } from '../hls-chunk-source';
import { RecordedChunkSource } from '../recorded-chunk-source';

const guard = {
  assertMediaBytes: vi.fn(),
  assertMediaFile: vi.fn(),
};
const refusal = (reason: LiveScanRefusalReason): LiveScanRefusalError =>
  new LiveScanRefusalError(reason);
const fourSeconds = { exitCode: 0, stdout: Buffer.alloc(4 * 16000 * 2, 1), stderrTail: '' };
const flush = () => new Promise((done) => setImmediate(done));

beforeEach(() => {
  vi.resetAllMocks();
  guard.assertMediaBytes.mockResolvedValue(undefined);
  guard.assertMediaFile.mockResolvedValue(undefined);
  runBoundedProcess.mockResolvedValue(fourSeconds);
});

describe('an HLS segment from the network (HlsChunkSource)', () => {
  const fetcher = { fetchObject: vi.fn() };
  const playlist = (extra = '') =>
    `#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:0\n${extra}#EXTINF:4.0,\nseg0.ts\n#EXTINF:4.0,\nseg1.ts\n`;
  let directory: string;
  let events: string[];

  function source(kind: LiveSourceKind = LiveSourceKind.HLS): HlsChunkSource {
    directory = mkdtempSync(join(tmpdir(), 'scan-hls-'));
    events = [];
    return new HlsChunkSource(
      {
        lease: { runId: 'r', generation: 1 },
        streamId: 's',
        mode: LiveMode.AUDIO,
        sourceKind: kind,
        sourceUrl: 'https://cdn.example.com/live/index.m3u8',
        declaredHost: 'cdn.example.com',
        startedAt: new Date(),
      },
      fetcher as never,
      { touch: vi.fn(), readFile: vi.fn() } as never,
      guard as never,
      directory,
    );
  }

  beforeEach(() => {
    fetcher.fetchObject.mockReset().mockImplementation((url: URL) =>
      Promise.resolve({
        body: url.pathname.endsWith('.m3u8')
          ? Buffer.from(playlist('#EXT-X-MAP:URI="init.mp4"\n'))
          : Buffer.from(`bytes of ${url.pathname}`),
      }),
    );
  });

  it('scans the segment with its init segment BEFORE it is written to the disk, then decodes it', async () => {
    const hls = source();
    guard.assertMediaBytes.mockImplementation(() => {
      events.push(`scan (files on disk: ${String(readdirSync(directory).length)})`);
      return Promise.resolve();
    });
    runBoundedProcess.mockImplementation(() => {
      events.push('decode');
      return Promise.resolve(fourSeconds);
    });
    await hls.poll();
    expect(events).toEqual(['scan (files on disk: 0)', 'decode']);
    expect(guard.assertMediaBytes).toHaveBeenCalledTimes(1);
    const scanned = guard.assertMediaBytes.mock.calls[0]?.[0] as Buffer;
    expect(scanned.toString()).toBe('bytes of /live/init.mp4bytes of /live/seg1.ts');
    await hls.dispose();
  });

  it.each([
    ['an infected', LiveScanRefusalReason.REJECTED],
    ['a not-a-media', LiveScanRefusalReason.UNSUPPORTED],
    ['an over-limit', LiveScanRefusalReason.TOO_LARGE],
    ['an unscanned (no verdict)', LiveScanRefusalReason.UNAVAILABLE],
  ])('%s segment is never written and never decoded; the poll fails', async (_name, reason) => {
    const hls = source();
    guard.assertMediaBytes.mockRejectedValue(refusal(reason));
    await expect(hls.poll()).rejects.toThrow(`LIVE_SCAN_${reason}`);
    expect(readdirSync(directory)).toHaveLength(0);
    expect(runBoundedProcess).not.toHaveBeenCalled();
    await hls.dispose();
  });

  it('goes on with the next segment once the scanner is back (the poll failure is counted by the run worker)', async () => {
    const hls = source();
    let fetched = 0;
    fetcher.fetchObject.mockImplementation((url: URL) => {
      if (!url.pathname.endsWith('.m3u8')) return Promise.resolve({ body: Buffer.from('segment') });
      const first = fetched;
      fetched += 1;
      return Promise.resolve({
        body: Buffer.from(
          `#EXTM3U
#EXT-X-MEDIA-SEQUENCE:${String(first)}
#EXTINF:4.0,
seg${String(first)}.ts
#EXTINF:4.0,
seg${String(first + 1)}.ts
`,
        ),
      });
    });
    guard.assertMediaBytes.mockRejectedValueOnce(refusal(LiveScanRefusalReason.UNAVAILABLE));
    await expect(hls.poll()).rejects.toThrow();
    expect(runBoundedProcess).not.toHaveBeenCalled();
    await hls.poll();
    expect(runBoundedProcess).toHaveBeenCalledTimes(1);
    await hls.dispose();
  });

  it('a local fixture (platform content, not bytes anyone handed us) is not scanned', async () => {
    const hls = source(LiveSourceKind.FIXTURE);
    const fixtures = {
      touch: vi.fn(),
      readFile: vi.fn((_name: string, file: string) =>
        Promise.resolve(Buffer.from(file === 'index.m3u8' ? playlist() : 'TS')),
      ),
    };
    (hls as unknown as { fixtures: unknown }).fixtures = fixtures;
    await hls.poll();
    expect(guard.assertMediaBytes).not.toHaveBeenCalled();
    expect(runBoundedProcess).toHaveBeenCalled();
    await hls.dispose();
  });
});

describe('a downloaded recording (RecordedChunkSource)', () => {
  let directory: string;
  let media: string;
  const download = vi.fn();
  const source = () =>
    new RecordedChunkSource(
      { mode: LiveMode.AUDIO, startedAt: new Date() } as never,
      { download } as never,
      guard as never,
      directory,
      {
        watchUrl: 'https://vt.tiktok.com/ZSsYongoV/',
        summary: true,
        canAdvance: () => Promise.resolve(true),
      },
    );
  const poll = async (recorded: RecordedChunkSource) => {
    const result = await recorded.poll();
    await flush();
    return result;
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'scan-rec-'));
    media = join(directory, 'media.mkv');
    writeFileSync(media, 'a recording');
    download.mockReset().mockResolvedValue(media);
    runBoundedProcess.mockImplementation((binary: string) =>
      Promise.resolve(
        binary === 'ffprobe'
          ? { exitCode: 0, stdout: Buffer.from('74.0\n'), stderrTail: '' }
          : { exitCode: 0, stdout: Buffer.alloc(64), stderrTail: '' },
      ),
    );
  });

  it('is scanned before ffprobe opens it, then played as before', async () => {
    const order: string[] = [];
    guard.assertMediaFile.mockImplementation(() => {
      order.push('scan');
      return Promise.resolve();
    });
    runBoundedProcess.mockImplementation((binary: string) => {
      order.push(binary);
      return Promise.resolve(
        binary === 'ffprobe'
          ? { exitCode: 0, stdout: Buffer.from('74.0\n'), stderrTail: '' }
          : { exitCode: 0, stdout: Buffer.alloc(64), stderrTail: '' },
      );
    });
    const recorded = source();
    await poll(recorded);
    await poll(recorded);
    expect(order.slice(0, 2)).toEqual(['scan', 'ffprobe']);
    expect(guard.assertMediaFile).toHaveBeenCalledWith(media, FileScanMediaClass.AUDIO);
    expect(guard.assertMediaFile).toHaveBeenCalledTimes(1);
  });

  it('an infected or unusable recording is deleted, never probed, never decoded, and never scanned twice', async () => {
    guard.assertMediaFile.mockRejectedValue(refusal(LiveScanRefusalReason.REJECTED));
    const recorded = source();
    await poll(recorded);
    await expect(recorded.poll()).rejects.toThrow('LIVE_SCAN_REJECTED');
    await expect(recorded.poll()).rejects.toThrow('LIVE_SCAN_REJECTED');
    expect(existsSync(media)).toBe(false);
    expect(runBoundedProcess).not.toHaveBeenCalled();
    expect(guard.assertMediaFile).toHaveBeenCalledTimes(1);
  });

  // Independent review RV-L, items 3 and 8.
  it('a permanent refusal ends the run at once: it is a fatal error, not a poll failure to be counted', async () => {
    guard.assertMediaFile.mockRejectedValue(refusal(LiveScanRefusalReason.UNSUPPORTED));
    const recorded = source();
    await poll(recorded);
    await expect(recorded.poll()).rejects.toBeInstanceOf(LiveRunFatalError);
  });

  it('a recording yt-dlp refused as larger than max-filesize ends the run at once, naming the size, with no file to scan', async () => {
    download.mockRejectedValue(new RecordedVideoTooLargeError());
    const recorded = source();
    await recorded.poll();
    await flush();
    const failure = await recorded.poll().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LiveRunFatalError);
    expect((failure as Error).message).toBe('LIVE_RECORDED_TOO_LARGE');
    expect(guard.assertMediaFile).not.toHaveBeenCalled();
    expect(runBoundedProcess).not.toHaveBeenCalled();
  });

  it('a clean file that is not playable is scanned once, not on every poll', async () => {
    runBoundedProcess.mockResolvedValue({ exitCode: 1, stdout: Buffer.alloc(0), stderrTail: '' });
    const recorded = source();
    await poll(recorded);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(recorded.poll()).rejects.toThrow('LIVE_RECORDED_UNREADABLE');
    }
    expect(guard.assertMediaFile).toHaveBeenCalledTimes(1);
  });

  it('a clean file that changed since its scan is scanned again', async () => {
    runBoundedProcess.mockResolvedValue({ exitCode: 1, stdout: Buffer.alloc(0), stderrTail: '' });
    const recorded = source();
    await poll(recorded);
    await expect(recorded.poll()).rejects.toThrow();
    writeFileSync(media, 'a different, longer recording');
    await expect(recorded.poll()).rejects.toThrow();
    expect(guard.assertMediaFile).toHaveBeenCalledTimes(2);
  });

  it('a recording above what the scan takes is refused and removed, not skipped', async () => {
    guard.assertMediaFile.mockRejectedValue(refusal(LiveScanRefusalReason.TOO_LARGE));
    const recorded = source();
    await poll(recorded);
    await expect(recorded.poll()).rejects.toThrow('LIVE_SCAN_TOO_LARGE');
    expect(existsSync(media)).toBe(false);
    expect(runBoundedProcess).not.toHaveBeenCalled();
  });

  it('a scanner with no verdict keeps the file, probes nothing, and is asked again once the retry wait has passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(5_000_000);
    guard.assertMediaFile.mockRejectedValueOnce(refusal(LiveScanRefusalReason.UNAVAILABLE));
    const recorded = source();
    await poll(recorded);
    await expect(recorded.poll()).rejects.toThrow('LIVE_SCAN_UNAVAILABLE');
    expect(existsSync(media)).toBe(true);
    expect(runBoundedProcess).not.toHaveBeenCalled();
    vi.setSystemTime(5_000_000 + FILE_SCAN_STREAM_RETRY_MS + 1000);
    const next = await recorded.poll();
    expect(guard.assertMediaFile).toHaveBeenCalledTimes(2);
    expect(next.ended).toBe(false);
    expect(runBoundedProcess).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('does not send the file again before the retry wait is over: a busy or absent scanner is not hammered every poll', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(5_000_000);
    guard.assertMediaFile.mockRejectedValue(refusal(LiveScanRefusalReason.UNAVAILABLE));
    const recorded = source();
    await poll(recorded);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(recorded.poll()).rejects.toThrow('LIVE_SCAN_UNAVAILABLE');
      vi.setSystemTime(5_000_000 + (attempt + 1) * 2000);
    }
    expect(guard.assertMediaFile).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('declares video to the scan for a video mode', async () => {
    const recorded = new RecordedChunkSource(
      { mode: LiveMode.AUDIO_VISION, startedAt: new Date() } as never,
      { download } as never,
      guard as never,
      directory,
      {
        watchUrl: 'https://vt.tiktok.com/ZSsYongoV/',
        summary: true,
        canAdvance: () => Promise.resolve(true),
      },
    );
    await poll(recorded);
    await poll(recorded);
    expect(guard.assertMediaFile).toHaveBeenCalledWith(media, FileScanMediaClass.VIDEO);
  });
});
