/* eslint-disable security/detect-non-literal-fs-filename -- a temp dir created by the spec itself */
// The guard every user or third-party byte of Live passes: size, first bytes, then the scan. It returns only for
// bytes the scan called clean. An infected input and a scan with no verdict both end in a refusal, and in
// neither case does a later step get the bytes.

import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FILE_SCAN_MAX_BYTES } from '../constants/file-scan.constants';
import { FileScanMediaClass } from '../enums/file-scan-media-class.enum';
import { FileScanVerdict } from '../enums/file-scan-verdict.enum';
import { LiveScanRefusalReason } from '../enums/live-scan-refusal-reason.enum';
import { LiveMediaGuardService } from '../services/live-media-guard.service';

const scanner = { scan: vi.fn(), streamScan: vi.fn() };
const guard = () => new LiveMediaGuardService(scanner as never);
const wav = (size = 3000): Buffer =>
  Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.alloc(4),
    Buffer.from('WAVEfmt '),
    Buffer.alloc(size),
  ]);
const transport = (size = 188 * 40): Buffer => {
  const bytes = Buffer.alloc(size, 0xff);
  for (let at = 0; at < size; at += 188) bytes[at] = 0x47;
  return bytes;
};
const reason = (promise: Promise<void>): Promise<string> =>
  promise.then(
    () => 'ACCEPTED',
    (error: { reason?: string }) => error.reason ?? 'OTHER',
  );

let directory: string;
beforeEach(async () => {
  scanner.scan.mockReset().mockResolvedValue(FileScanVerdict.CLEAN);
  scanner.streamScan.mockReset().mockResolvedValue(FileScanVerdict.CLEAN);
  directory = await mkdtemp(join(tmpdir(), 'live-guard-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('assertWav (the browser capture chunk)', () => {
  it('scans a WAV once, declared as audio/wav under a fixed name', async () => {
    const bytes = wav();
    await guard().assertWav(bytes);
    expect(scanner.scan).toHaveBeenCalledTimes(1);
    expect(scanner.scan).toHaveBeenCalledWith(bytes, {
      filename: 'capture.wav',
      mimeType: 'audio/wav',
    });
  });

  it('refuses what is not a RIFF/WAVE, empty or too big before any call', async () => {
    expect(await reason(guard().assertWav(Buffer.from('<html>not audio</html>')))).toBe(
      LiveScanRefusalReason.UNSUPPORTED,
    );
    expect(await reason(guard().assertWav(Buffer.alloc(0)))).toBe(
      LiveScanRefusalReason.UNSUPPORTED,
    );
    expect(await reason(guard().assertWav(wav(FILE_SCAN_MAX_BYTES)))).toBe(
      LiveScanRefusalReason.TOO_LARGE,
    );
    expect(scanner.scan).not.toHaveBeenCalled();
  });
});

describe('every refusal and every missing verdict is an error, never a pass', () => {
  it('a scan that says no is REJECTED', async () => {
    scanner.scan.mockResolvedValue(FileScanVerdict.REJECTED);
    expect(await reason(guard().assertWav(wav()))).toBe(LiveScanRefusalReason.REJECTED);
    expect(await reason(guard().assertMediaBytes(transport()))).toBe(
      LiveScanRefusalReason.REJECTED,
    );
  });

  it('a scan with no verdict is UNAVAILABLE', async () => {
    scanner.scan.mockResolvedValue(FileScanVerdict.UNAVAILABLE);
    expect(await reason(guard().assertWav(wav()))).toBe(LiveScanRefusalReason.UNAVAILABLE);
    expect(await reason(guard().assertMediaBytes(transport()))).toBe(
      LiveScanRefusalReason.UNAVAILABLE,
    );
  });

  it('an unexpected verdict value is not a pass either', async () => {
    scanner.scan.mockResolvedValue('MAYBE');
    expect(await reason(guard().assertWav(wav()))).toBe(LiveScanRefusalReason.UNAVAILABLE);
  });
});

describe('assertMediaBytes (an HLS segment, before it reaches the disk)', () => {
  it('scans a transport stream segment as application/octet-stream under a fixed name', async () => {
    const bytes = transport();
    await guard().assertMediaBytes(bytes);
    expect(scanner.scan).toHaveBeenCalledWith(bytes, {
      filename: 'media.bin',
      mimeType: 'application/octet-stream',
    });
  });

  it.each([
    ['a playlist', Buffer.from('#EXTM3U\n#EXTINF:6,\nfile:///etc/passwd\n'.repeat(30))],
    ['an HTML page', Buffer.from('<html>blocked</html>'.repeat(40))],
    ['a program', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(4000)])],
    ['an empty body', Buffer.alloc(0)],
  ])('refuses %s by its first bytes, before the scanner', async (_name, bytes) => {
    expect(await reason(guard().assertMediaBytes(bytes))).toBe(LiveScanRefusalReason.UNSUPPORTED);
    expect(scanner.scan).not.toHaveBeenCalled();
  });

  it('refuses a body above what the scan takes (15 MiB), never skips it', async () => {
    expect(await reason(guard().assertMediaBytes(transport(FILE_SCAN_MAX_BYTES + 188)))).toBe(
      LiveScanRefusalReason.TOO_LARGE,
    );
    expect(scanner.scan).not.toHaveBeenCalled();
    await guard().assertMediaBytes(transport(188 * 79_000));
    expect(scanner.scan).toHaveBeenCalledTimes(1);
  });
});

describe('assertMediaFile (a downloaded recording, before ffprobe)', () => {
  it('reads a regular file, sniffs it and scans it', async () => {
    const path = join(directory, 'media.ts');
    await writeFile(path, transport());
    await guard().assertMediaFile(path);
    expect(scanner.scan).toHaveBeenCalledTimes(1);
  });

  it('refuses a missing file, an empty one and a folder', async () => {
    expect(await reason(guard().assertMediaFile(join(directory, 'gone.mkv')))).toBe(
      LiveScanRefusalReason.UNSUPPORTED,
    );
    const empty = join(directory, 'empty.mkv');
    await writeFile(empty, '');
    expect(await reason(guard().assertMediaFile(empty))).toBe(LiveScanRefusalReason.UNSUPPORTED);
    expect(await reason(guard().assertMediaFile(directory))).toBe(
      LiveScanRefusalReason.UNSUPPORTED,
    );
    expect(scanner.scan).not.toHaveBeenCalled();
  });

  describe('a recording above what the base64 route takes goes to the stream route (ADR-262 addendum)', () => {
    const big = async (head: Buffer = mkv(), size = FILE_SCAN_MAX_BYTES + 1): Promise<string> => {
      const path = join(directory, 'big.mkv');
      const bytes = Buffer.alloc(size, 0);
      head.copy(bytes);
      await writeFile(path, bytes);
      return path;
    };
    const mkv = (): Buffer => Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]);

    it('streams it, never reads it into one buffer, and never sends it to the base64 route', async () => {
      const path = await big();
      await guard().assertMediaFile(path);
      expect(scanner.streamScan).toHaveBeenCalledTimes(1);
      expect(scanner.streamScan).toHaveBeenCalledWith(path, FileScanMediaClass.VIDEO);
      expect(scanner.scan).not.toHaveBeenCalled();
    });

    it('a file of exactly the base64 limit still takes the base64 route', async () => {
      const path = await big(transport(), FILE_SCAN_MAX_BYTES);
      await guard().assertMediaFile(path);
      expect(scanner.scan).toHaveBeenCalledTimes(1);
      expect(scanner.streamScan).not.toHaveBeenCalled();
    });

    it('sniffs first: a big file that is not media is refused before one byte is streamed', async () => {
      const path = await big(Buffer.from('<html>not media</html>'));
      expect(await reason(guard().assertMediaFile(path))).toBe(LiveScanRefusalReason.UNSUPPORTED);
      expect(scanner.streamScan).not.toHaveBeenCalled();
    });

    it('declares audio for an audio-only container and the caller hint for an ambiguous one', async () => {
      await guard().assertMediaFile(await big(Buffer.from('ID3\x04\0\0\0\0')));
      expect(scanner.streamScan).toHaveBeenLastCalledWith(
        expect.any(String),
        FileScanMediaClass.AUDIO,
      );
      await guard().assertMediaFile(await big(), FileScanMediaClass.AUDIO);
      expect(scanner.streamScan).toHaveBeenLastCalledWith(
        expect.any(String),
        FileScanMediaClass.AUDIO,
      );
      await guard().assertMediaFile(await big());
      expect(scanner.streamScan).toHaveBeenLastCalledWith(
        expect.any(String),
        FileScanMediaClass.VIDEO,
      );
    });

    it('maps the verdicts: refused is REJECTED, no verdict is UNAVAILABLE', async () => {
      const path = await big();
      scanner.streamScan.mockResolvedValue(FileScanVerdict.REJECTED);
      expect(await reason(guard().assertMediaFile(path))).toBe(LiveScanRefusalReason.REJECTED);
      scanner.streamScan.mockResolvedValue(FileScanVerdict.UNAVAILABLE);
      expect(await reason(guard().assertMediaFile(path))).toBe(LiveScanRefusalReason.UNAVAILABLE);
      scanner.streamScan.mockResolvedValue('MAYBE');
      expect(await reason(guard().assertMediaFile(path))).toBe(LiveScanRefusalReason.UNAVAILABLE);
    });

    it('allows one stream scan in flight in the process: a second is no verdict at once, and the slot is given back', async () => {
      const path = await big();
      let release: (verdict: FileScanVerdict) => void = () => {};
      scanner.streamScan.mockImplementationOnce(
        () => new Promise<FileScanVerdict>((resolve) => (release = resolve)),
      );
      const first = guard().assertMediaFile(path);
      await vi.waitFor(() => expect(scanner.streamScan).toHaveBeenCalledTimes(1));
      expect(await reason(guard().assertMediaFile(path))).toBe(LiveScanRefusalReason.UNAVAILABLE);
      expect(scanner.streamScan).toHaveBeenCalledTimes(1);
      release(FileScanVerdict.CLEAN);
      await first;
      await guard().assertMediaFile(path);
      expect(scanner.streamScan).toHaveBeenCalledTimes(2);
    });

    it('gives the slot back when the scan throws', async () => {
      const path = await big();
      scanner.streamScan.mockRejectedValueOnce(new Error('boom'));
      await expect(guard().assertMediaFile(path)).rejects.toThrow('boom');
      await guard().assertMediaFile(path);
    });
  });

  it('never follows a link', async () => {
    const target = join(directory, 'real.ts');
    await writeFile(target, transport());
    const link = join(directory, 'link.ts');
    try {
      await symlink(target, link);
    } catch {
      return; // no permission to make a link on this system: nothing to prove here
    }
    expect(await reason(guard().assertMediaFile(link))).toBe(LiveScanRefusalReason.UNSUPPORTED);
    expect(scanner.scan).not.toHaveBeenCalled();
  });

  it('an infected recording is REJECTED', async () => {
    const path = join(directory, 'media.ts');
    await writeFile(path, transport());
    scanner.scan.mockResolvedValue(FileScanVerdict.REJECTED);
    expect(await reason(guard().assertMediaFile(path))).toBe(LiveScanRefusalReason.REJECTED);
  });
});
