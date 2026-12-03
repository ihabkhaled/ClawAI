/* eslint-disable security/detect-non-literal-fs-filename -- a temp dir created by the spec itself */
// The sniff and the ClamAV scan of a file a LINK download produced, in the isolated worker (audit gap G3): the same
// signature rules family and the same scanner client as the upload check, a fake clamd on a real socket, the real
// file adapter and clamd client. Nothing here may be accepted unscanned.

import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import { LiveRole } from '../../../../common/enums/live-role.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightUploadCheckCopyAdapter } from '../adapters/highlight-upload-check-copy.adapter';
import { HighlightUploadCheckFilesAdapter } from '../adapters/highlight-upload-check-files.adapter';
import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import { HighlightSourceScanService } from '../services/highlight-source-scan.service';
import { HighlightUploadCheckService } from '../services/highlight-upload-check.service';
import {
  type FakeClamd,
  FakeClamdMode,
  fakeVirusMarker,
  startFakeClamd,
} from './support/fake-clamd';

const config = {
  NODE_ENV: 'test',
  LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER,
  HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: false,
};
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: () => config } }));

const MP4_HEAD = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
const MB = 1024 * 1024;
const probe = vi.fn();
const signal = new AbortController().signal;

let root: string;
let clamd: FakeClamd;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'highlight-source-scan-'));
  clamd = await startFakeClamd();
  probe.mockReset();
  Object.assign(config, {
    NODE_ENV: 'test',
    LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER,
    HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: false,
  });
});

afterEach(async () => {
  await clamd.close();
  await rm(root, { recursive: true, force: true });
});

function service(): HighlightSourceScanService {
  const files = new HighlightUploadCheckFilesAdapter();
  const check = new HighlightUploadCheckService(
    root,
    files,
    new HighlightClamdClient({ host: '127.0.0.1', port: clamd.port }),
    { probeFile: probe } as never,
    new HighlightUploadCheckCopyAdapter(),
  );
  return new HighlightSourceScanService(files, check);
}

async function download(content: Buffer, name = 'source.mkv'): Promise<string> {
  await mkdir(join(root, 'work', 'job1'), { recursive: true });
  const path = join(root, 'work', 'job1', name);
  await writeFile(path, content);
  return path;
}

function video(size = 100_000, head = MP4_HEAD): Buffer {
  const data = Buffer.alloc(size, 'v');
  head.copy(data);
  return data;
}

const scan = (path: string, maxBytes = BigInt(64 * MB)) =>
  service().scanDownloaded(path, { maxBytes }, signal);
const refusal = async (promise: Promise<unknown>): Promise<string> =>
  promise.then(
    () => 'ACCEPTED',
    (error: unknown) => (error instanceof HighlightError ? error.code : 'OTHER'),
  );

describe('a clean download', () => {
  it('is sniffed, scanned once over INSTREAM and accepted; ffprobe is not this service', async () => {
    await scan(await download(video()));
    expect(clamd.connections).toBe(1);
    expect(probe).not.toHaveBeenCalled();
  });

  it('returns the sha256 of the bytes the scanner saw, so the caller can check the file it records', async () => {
    const data = video();
    const verdict = await scan(await download(data));
    expect(verdict.sha256).toBe(createHash('sha256').update(data).digest('hex'));
  });

  it('takes a transport stream and a Flash video, which an upload would refuse', async () => {
    const ts = Buffer.alloc(188 * 4, 0xff);
    for (const at of [0, 188, 376, 564]) ts[at] = 0x47;
    await scan(await download(ts, 'source.ts'));
    await scan(
      await download(video(5_000, Buffer.from([0x46, 0x4c, 0x56, 0x01, 5])), 'source.flv'),
    );
    expect(clamd.connections).toBe(2);
  });
});

describe('a download that must never go on', () => {
  it('an infected file is refused with the infected code, naming no signature', async () => {
    const data = video();
    fakeVirusMarker().copy(data, 3000);
    const outcome = await refusal(scan(await download(data)));
    expect(outcome).toBe(HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED);
  });

  it.each([
    ['an HTML page saved as a video', Buffer.from('<html><body>blocked</body></html>'.repeat(60))],
    ['a playlist', Buffer.from('#EXTM3U\n#EXTINF:10,\nfile:///etc/passwd\n'.repeat(20))],
    ['a program', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(4000)])],
    ['three bytes', Buffer.alloc(3)],
  ])('%s is refused by its first bytes before the scanner sees a byte', async (_name, data) => {
    expect(await refusal(scan(await download(data)))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
    expect(clamd.connections).toBe(0);
  });

  it('an empty or missing file is a failed download, not a pass', async () => {
    expect(await refusal(scan(await download(Buffer.alloc(0))))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    );
    expect(await refusal(scan(join(root, 'work', 'job1', 'gone.mkv')))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    );
    expect(clamd.connections).toBe(0);
  });

  it('a file above the cap is too large, before the scanner', async () => {
    const path = await download(video(10_000));
    expect(await refusal(scan(path, 9_999n))).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    expect(clamd.connections).toBe(0);
  });

  it('a file above what the scanner can take is the scan-limit code, not the user-owned too-long video', async () => {
    const files = {
      fileBytes: async () => 2_147_483_646n,
      head: async () => video(),
    };
    const scannerLimit = new HighlightSourceScanService(files as never, {} as never);
    expect(
      await refusal(scannerLimit.scanDownloaded('/x', { maxBytes: 8n * 1024n ** 3n }, signal)),
    ).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT);
    // Above the cap the policy itself gave: user-owned, as before.
    expect(await refusal(scannerLimit.scanDownloaded('/x', { maxBytes: 1_000_000n }, signal))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    );
  });

  it('an abort is not turned into a verdict', async () => {
    const path = await download(video());
    const stop = new AbortController();
    stop.abort(new Error('PROCESS_ABORTED'));
    await expect(
      service().scanDownloaded(path, { maxBytes: BigInt(64 * MB) }, stop.signal),
    ).rejects.toThrow('PROCESS_ABORTED');
  });
});

describe('a scanner that gives no verdict is never a pass', () => {
  it.each([
    ['is down', async () => clamd.close()],
    [
      'answers garbage',
      async () => {
        clamd.mode = FakeClamdMode.GARBAGE;
      },
    ],
    [
      'hangs up',
      async () => {
        clamd.mode = FakeClamdMode.HANG_UP;
      },
    ],
    [
      'has a smaller limit',
      async () => {
        clamd.mode = FakeClamdMode.LIMIT;
        clamd.limitBytes = 10;
      },
    ],
  ])('the scan-unavailable code, kept for a retry, when it %s', async (_name, break_) => {
    const path = await download(video(500_000));
    await break_();
    expect(await refusal(scan(path))).toBe(HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE);
  });
});

describe("the development switch is the upload check's own", () => {
  it('skips only with the flag, outside production, in the all role', async () => {
    Object.assign(config, { LIVE_ROLE: LiveRole.ALL, HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: true });
    await clamd.close();
    await scan(await download(video()));
  });

  it('never skips in production or the worker role even with the flag', async () => {
    Object.assign(config, { HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: true, NODE_ENV: 'production' });
    await clamd.close();
    expect(await refusal(scan(await download(video())))).toBe(
      HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
    );
  });
});
