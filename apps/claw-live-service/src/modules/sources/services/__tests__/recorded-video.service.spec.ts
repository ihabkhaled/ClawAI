// The recorded-video download (owner order 2026-12-03): the safety scan takes at most FILE_SCAN_MAX_BYTES, so yt-dlp
// is told not to fetch more, does not merge two streams with its own ffmpeg before the scan, and a recording it
// skipped as too large is a specific outcome, not "the download failed".

import { FILE_SCAN_STREAM_MAX_BYTES } from '../../../file-scan/constants/file-scan.constants';
import {
  YTDLP_RECORDED_AUDIO_FORMAT,
  YTDLP_RECORDED_DOWNLOAD_ARGS,
  YTDLP_RECORDED_MAX_FILESIZE,
  YTDLP_RECORDED_VISION_FORMAT,
} from '../../constants/recorded-video.constants';
import { RecordedVideoTooLargeError } from '../../errors/recorded-video-too-large.error';
import { RecordedVideoService } from '../recorded-video.service';

const result = (stderrTail: string, stdout = '') => ({
  exitCode: 0,
  stdout: Buffer.from(stdout),
  stderrTail,
});

describe('what yt-dlp is asked for', () => {
  it('never merges: no format selector joins two streams and no merge output is requested', () => {
    expect(YTDLP_RECORDED_VISION_FORMAT).not.toContain('+');
    expect(YTDLP_RECORDED_AUDIO_FORMAT).not.toContain('+');
    expect(YTDLP_RECORDED_DOWNLOAD_ARGS).not.toContain('--merge-output-format');
  });

  it('stops at what the stream scan can take: a recording over the limit is not downloaded to be refused afterwards', () => {
    const at = YTDLP_RECORDED_DOWNLOAD_ARGS.indexOf('--max-filesize');
    expect(YTDLP_RECORDED_DOWNLOAD_ARGS[at + 1]).toBe(YTDLP_RECORDED_MAX_FILESIZE);
    const mebibytes = Number(YTDLP_RECORDED_MAX_FILESIZE.replace('M', ''));
    expect(YTDLP_RECORDED_MAX_FILESIZE.endsWith('M')).toBe(true);
    expect(mebibytes * 1024 * 1024).toBeLessThanOrEqual(FILE_SCAN_STREAM_MAX_BYTES);
  });
});

describe('RecordedVideoService.download', () => {
  const run = vi.fn();
  const service = () => new RecordedVideoService({ run } as never);

  beforeEach(() => {
    run.mockReset();
  });

  it('throws the too-large error when yt-dlp skipped the file for max-filesize', async () => {
    run.mockImplementation(async (request: { accept: (run: unknown) => boolean }) => {
      request.accept(
        result(
          '[download] File is larger than max-filesize (90000000 bytes > 14680064 bytes). Aborting.',
        ),
      );
      return null;
    });
    await expect(
      service().download('https://example.com/v', '/tmp/x', false),
    ).rejects.toBeInstanceOf(RecordedVideoTooLargeError);
  });

  it('a download that failed for another reason is still null, not "too large"', async () => {
    run.mockImplementation(async (request: { accept: (run: unknown) => boolean }) => {
      request.accept(result('ERROR: Video unavailable'));
      return null;
    });
    await expect(service().download('https://example.com/v', '/tmp/x', true)).resolves.toBeNull();
  });
});
