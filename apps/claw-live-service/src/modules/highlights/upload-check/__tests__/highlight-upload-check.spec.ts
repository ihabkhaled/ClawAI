// One run of the isolated check (ADR-259): the order (size and magic bytes, then the scan, then ffprobe), every
// refusal code, a scanner with no verdict, and the explicit development switch. The tool is a fake; the scanner is
// a fake clamd on a real socket; the file adapter and the clamd client are the real ones.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import { LiveRole } from '../../../../common/enums/live-role.enum';
import { HighlightProbeScope } from '../../contracts/enums/highlight-probe-scope.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightUploadCheckCopyAdapter } from '../adapters/highlight-upload-check-copy.adapter';
import { HighlightUploadCheckFilesAdapter } from '../adapters/highlight-upload-check-files.adapter';
import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import type { HighlightUploadClaim } from '../types/highlight-upload-check.types';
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
const EBML_HEAD = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]);
const GOOD = {
  durationMs: 600_000,
  width: 1920,
  height: 1080,
  framesPerSecond: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  hasVideo: true,
  hasAudio: true,
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2' as string | null,
};
const calls: string[] = [];
let probed: Record<string, unknown> | Error = GOOD;
const tool = {
  probeFile: vi.fn((_path: string) => {
    calls.push('probe');
    return probed instanceof Error
      ? Promise.reject(probed)
      : Promise.resolve({ ...GOOD, ...probed, bytes: 1_000_000n });
  }),
};

let root: string;
let clamd: FakeClamd;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'highlight-check-'));
  clamd = await startFakeClamd();
  calls.length = 0;
  probed = GOOD;
  tool.probeFile.mockClear();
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

function service(): HighlightUploadCheckService {
  return new HighlightUploadCheckService(
    root,
    new HighlightUploadCheckFilesAdapter(),
    new HighlightClamdClient({ host: '127.0.0.1', port: clamd.port }),
    tool as never,
    new HighlightUploadCheckCopyAdapter(),
  );
}

async function place(id: string, content: Buffer): Promise<HighlightUploadClaim> {
  await mkdir(join(root, 'uploads', id), { recursive: true });
  await writeFile(join(root, 'uploads', id, 'source.bin'), content);
  return {
    id,
    sizeBytes: BigInt(content.length),
    maxSeconds: 1800,
    maxHeight: 1080,
    maxBytes: BigInt(64 * 1024 * 1024),
    generation: 1,
    attempts: 1,
    queuedAt: new Date(),
  };
}

function video(size = 100_000, head = MP4_HEAD): Buffer {
  const data = Buffer.alloc(size, 'v');
  head.copy(data);
  return data;
}

const run = (claim: HighlightUploadClaim) => service().run(claim, new AbortController().signal);

describe('the order of the check', () => {
  it('passes a clean MP4: signature, scan, probe, and the facts carry the scan pass sha256', async () => {
    const claim = await place('up1', video());
    const outcome = await run(claim);
    expect(outcome).toMatchObject({
      kind: 'PASSED',
      facts: { durationMs: 600_000, width: 1920, height: 1080 },
    });
    expect(outcome.kind === 'PASSED' && outcome.facts.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(clamd.connections).toBe(1);
    expect(tool.probeFile).toHaveBeenCalledTimes(1);
  });

  it('accepts a WebM or Matroska signature', async () => {
    const claim = await place('up2', video(50_000, EBML_HEAD));
    probed = { formatName: 'matroska,webm' };
    expect((await run(claim)).kind).toBe('PASSED');
  });

  it('never probes a file the scanner did not clear: the scan comes first', async () => {
    const data = video();
    fakeVirusMarker().copy(data, 2000);
    const outcome = await run(await place('up3', data));
    expect(outcome).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED,
    });
    expect(tool.probeFile).not.toHaveBeenCalled();
  });

  it('refuses by the first bytes before the scanner or ffprobe see anything', async () => {
    for (const [name, content] of [
      ['text', Buffer.from('this is not a video\n'.repeat(500))],
      ['playlist', Buffer.from('#EXTM3U\n#EXTINF:10,\nfile:///etc/passwd\n'.repeat(20))],
      ['zip', Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(2000)])],
      [
        'png',
        Buffer.concat([
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
          Buffer.alloc(2000),
        ]),
      ],
      ['exe', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2000)])],
      ['empty-ish', Buffer.alloc(3)],
    ] as const) {
      expect([name, await run(await place(`sn-${name}`, content))]).toEqual([
        name,
        { kind: 'REFUSED', code: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED },
      ]);
    }
    expect(clamd.connections).toBe(0);
    expect(tool.probeFile).not.toHaveBeenCalled();
  });

  it('refuses a name that says mp4 only by being called mp4: the name is never read', async () => {
    // The file is stored as source.bin; no name reaches the check, so the first bytes alone decide.
    const outcome = await run(await place('up4', Buffer.from(`MZ${'x'.repeat(1000)}`)));
    expect(outcome.kind).toBe('REFUSED');
  });
});

describe('a scanner limit is not an infection (attack review item 3)', () => {
  it('is refused as a scan limit (not the user-owned too-long video), once, with no retry and no signature in the answer or the log', async () => {
    clamd.mode = FakeClamdMode.LIMITS_FOUND;
    const warn = vi.spyOn((await import('@nestjs/common')).Logger.prototype, 'warn');
    const outcome = await run(await place('lim1', video()));
    expect(outcome).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT,
    });
    expect(clamd.connections).toBe(1);
    expect(tool.probeFile).not.toHaveBeenCalled();
    expect(warn.mock.calls.map((call) => String(call[0])).join(' ')).not.toMatch(
      /heuristics|exceeded|maxscantime/iu,
    );
    warn.mockRestore();
  });
});

describe('the upload probe reads only the containers an upload can be (attack review item 5)', () => {
  it('asks ffprobe for the upload scope: mp4/mov and matroska/webm, not mpegts, flv or wav', async () => {
    await run(await place('scope1', video()));
    expect(tool.probeFile).toHaveBeenCalledWith(
      expect.any(String),
      expect.anything(),
      HighlightProbeScope.UPLOAD,
    );
  });
});

describe('the size rules', () => {
  it('a file of another size than recorded is incomplete', async () => {
    const claim = await place('s1', video(10_000));
    expect(await run({ ...claim, sizeBytes: 20_000n })).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
    });
  });

  it('a file above the cap stored with the check is too large, before the scan', async () => {
    const claim = await place('s2', video(10_000));
    expect(await run({ ...claim, maxBytes: 9_999n })).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    });
    expect(clamd.connections).toBe(0);
  });

  it('a file that is gone is expired', async () => {
    const claim = await place('s3', video());
    await rm(join(root, 'uploads', 's3'), { recursive: true });
    expect(await run(claim)).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED,
    });
  });

  it('an id that is not one path segment is refused, never turned into a path', async () => {
    const claim = await place('s4', video());
    expect(await run({ ...claim, id: '../s4' })).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
    });
  });
});

describe('the content rules after a clean scan (the same ones as before)', () => {
  it.each([
    [
      'a transport stream',
      { formatName: 'mpegts' },
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    ],
    ['no container name', { formatName: null }, HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
    [
      'audio only',
      { hasVideo: false, width: null, height: null },
      HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO,
    ],
    [
      'longer than the plan',
      { durationMs: 1801_000 + 20_000 },
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    ],
    [
      'a header claiming six hours',
      { durationMs: 6 * 3600_000 },
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
    ],
    ['4K', { width: 3840, height: 2160 }, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE],
    [
      'a decoder bomb frame rate',
      { framesPerSecond: 1000 },
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    ],
  ])('refuses %s', async (_name, answer, code) => {
    probed = answer;
    expect(await run(await place('c1', video()))).toEqual({ kind: 'REFUSED', code });
  });

  it('turns a tool failure into its plain code, and an unknown failure into unreadable, never its text', async () => {
    probed = new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT);
    expect(await run(await place('c2', video()))).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
    });
    probed = new Error('ffprobe: /secret/path exploded');
    const outcome = await run(await place('c3', video()));
    expect(outcome).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
    });
    expect(JSON.stringify(outcome)).not.toContain('secret');
  });
});

describe('a scanner that gives no verdict', () => {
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
  ])('RETRY, never a pass, when it %s', async (_name, break_) => {
    const claim = await place('r1', video(500_000));
    await break_();
    expect(await run(claim)).toEqual({ kind: 'RETRY' });
    expect(tool.probeFile).not.toHaveBeenCalled();
  });

  it('too many claims with no ending is refused as unavailable before anything is read', async () => {
    const claim = await place('r2', video());
    expect(await run({ ...claim, attempts: 5 })).toEqual({
      kind: 'REFUSED',
      code: HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE,
    });
    expect(clamd.connections).toBe(0);
  });

  it('logs only a category: neither an address nor a signature', async () => {
    const warn = vi.spyOn((await import('@nestjs/common')).Logger.prototype, 'warn');
    const data = video();
    fakeVirusMarker().copy(data, 2000);
    await run(await place('r3', data));
    await clamd.close();
    await run(await place('r4', video()));
    const logged = warn.mock.calls.map((call) => String(call[0])).join('\n');
    expect(logged).toMatch(/infected=true/u);
    expect(logged).toMatch(/UNREACHABLE/u);
    expect(logged).not.toMatch(/claw\.fake|marker|127\.0\.0\.1|ECONNREFUSED/iu);
    warn.mockRestore();
  });
});

describe('the development switch', () => {
  it('skips the scan only with the flag, outside production, in the all role, and still hashes the file', async () => {
    Object.assign(config, { LIVE_ROLE: LiveRole.ALL, HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: true });
    await clamd.close();
    const outcome = await run(await place('d1', video()));
    expect(outcome).toMatchObject({ kind: 'PASSED' });
    expect(outcome.kind === 'PASSED' && outcome.facts.sha256).toMatch(/^[0-9a-f]{64}$/u);
  });

  it.each([
    ['production', { NODE_ENV: 'production', LIVE_ROLE: LiveRole.ALL }],
    ['the worker role', { NODE_ENV: 'development', LIVE_ROLE: LiveRole.HIGHLIGHT_WORKER }],
    ['the api role', { NODE_ENV: 'development', LIVE_ROLE: LiveRole.API }],
  ])('never skips in %s even with the flag set', async (_name, extra) => {
    Object.assign(config, { HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: true, ...extra });
    await clamd.close();
    expect(await run(await place('d2', video()))).toEqual({ kind: 'RETRY' });
  });

  it('without the flag a scanner that is down is a RETRY even in development', async () => {
    Object.assign(config, { NODE_ENV: 'development', LIVE_ROLE: LiveRole.ALL });
    await clamd.close();
    expect(await run(await place('d3', video()))).toEqual({ kind: 'RETRY' });
  });
});
