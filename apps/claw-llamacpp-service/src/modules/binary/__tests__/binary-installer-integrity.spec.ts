import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { request } from 'undici';
import { type Mock, vi } from 'vitest';
import { AppConfig } from '../../../app/config/app.config';
import { detectPlatform, extractArchive } from '../../../common/utilities';
import { BinaryInstallErrorCode } from '../../../common/enums';
import { BinaryInstallError } from '../../../common/errors';
import { BinaryInstallerManager } from '../managers/binary-installer.manager';

// The installer is driven through its real entry (ensureInstalled). Only the network (undici
// request), the archive extractor and platform detection are fakes; hashing, redirects, the size
// cap and the file handling are the real code. BINARY_RELEASES is replaced by test platforms so a
// real archive hash can be computed from the fake bytes.
const ARCHIVE_BYTES = Buffer.from('fake-llama-archive-bytes');
const ARCHIVE_SHA = crypto.createHash('sha256').update(ARCHIVE_BYTES).digest('hex');
const ARCHIVE_URL =
  'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-test-bin.tar.gz';
const CDN_URL = 'https://release-assets.githubusercontent.com/asset/1?sig=SECRET-SIGNATURE';

vi.mock('undici', async () => ({
  ...(await vi.importActual<object>('undici')),
  request: vi.fn(),
}));

vi.mock('../../../common/utilities', async () => ({
  ...(await vi.importActual<object>('../../../common/utilities')),
  detectPlatform: vi.fn(),
  extractArchive: vi.fn(),
  getDiskSpace: vi.fn().mockResolvedValue({ freeBytes: 0n }),
}));

vi.mock('../constants/binary-releases.constants', async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    '../constants/binary-releases.constants',
  );
  const url = 'https://github.com/ggml-org/llama.cpp/releases/download/b9095/llama-test-bin.tar.gz';
  const sha = (await import('node:crypto'))
    .createHash('sha256')
    .update(Buffer.from('fake-llama-archive-bytes'))
    .digest('hex');
  const entry = (archiveSha256: string): object => ({
    archiveUrl: url,
    archiveSha256,
    binaryName: 'llama-server',
  });
  return {
    ...actual,
    BINARY_ARCHIVE_MAX_BYTES: 1024,
    BINARY_RELEASES: {
      'test-good': entry(sha),
      'test-good-upper': entry(sha.toUpperCase()),
      'test-wrong': entry('1'.repeat(64)),
      'test-zero': entry('0'.repeat(64)),
      'test-empty': entry(''),
      'test-short': entry('a'.repeat(63)),
      'test-nothex': entry('z'.repeat(64)),
    },
  };
});

type FakeResponse = {
  statusCode: number;
  headers?: Record<string, string>;
  body?: Buffer;
};

function respond(r: FakeResponse): object {
  return {
    statusCode: r.statusCode,
    headers: r.headers ?? {},
    body: Readable.from(r.body ? [r.body] : []),
  };
}

describe('BinaryInstallerManager integrity (real installer entry, fake downloader)', () => {
  let dataDir: string;
  let repo: { findActive: Mock; upsertActive: Mock };
  let installer: BinaryInstallerManager;
  const requestMock = request as unknown as Mock;

  function platform(key: string): void {
    (detectPlatform as Mock).mockResolvedValue({
      os: 'linux',
      arch: 'x64',
      gpuBackend: 'CPU',
      key,
    });
  }

  function serve(routes: Record<string, FakeResponse>): void {
    requestMock.mockImplementation(async (url: string) => {
      const route = routes[String(url)];
      if (!route) {
        throw new Error(`unexpected request to ${String(url)}`);
      }
      return respond(route);
    });
  }

  const requestedUrls = (): string[] => requestMock.mock.calls.map((c) => String(c[0]));
  const binDirEntries = (): string[] => {
    const binDir = path.join(dataDir, 'bin');
    return fs.existsSync(binDir) ? fs.readdirSync(binDir) : [];
  };

  async function expectRefused(code: BinaryInstallErrorCode): Promise<void> {
    const error = await installer.ensureInstalled().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(BinaryInstallError);
    expect((error as BinaryInstallError).code).toBe(code);
    expect(extractArchive).not.toHaveBeenCalled();
    expect(repo.upsertActive).not.toHaveBeenCalled();
    expect(binDirEntries()).toEqual([]);
  }

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'llamacpp-binary-'));
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      LLAMACPP_DATA_PATH: dataDir,
      LLAMACPP_FORCE_PINNED_BINARY: false,
    } as ReturnType<typeof AppConfig.get>);
    repo = {
      findActive: vi.fn().mockResolvedValue(null),
      upsertActive: vi.fn().mockResolvedValue(undefined),
    };
    installer = new BinaryInstallerManager(repo as never);
    requestMock.mockReset();
    (extractArchive as Mock).mockReset();
    (extractArchive as Mock).mockImplementation(async (_archive: string, dest: string) => {
      fs.writeFileSync(path.join(dest, 'llama-server'), 'binary');
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('installs when the archive matches the pinned hash, follows an allowed redirect and stores the verified hash', async () => {
    platform('test-good');
    serve({
      [ARCHIVE_URL]: { statusCode: 302, headers: { location: CDN_URL } },
      [CDN_URL]: {
        statusCode: 200,
        headers: { 'content-length': String(ARCHIVE_BYTES.length) },
        body: ARCHIVE_BYTES,
      },
    });

    const result = await installer.ensureInstalled();

    expect(result?.version).toBe('b9095');
    expect(extractArchive).toHaveBeenCalledTimes(1);
    expect(repo.upsertActive).toHaveBeenCalledWith(
      expect.objectContaining({ archiveSha256: ARCHIVE_SHA, platform: 'test-good' }),
    );
    // Nothing but the pinned archive URL and its redirect is ever contacted (no "latest" lookup).
    expect(requestedUrls()).toEqual([ARCHIVE_URL, CDN_URL]);
  });

  it('accepts a pinned hash written in upper case and stores it lower case', async () => {
    platform('test-good-upper');
    serve({ [ARCHIVE_URL]: { statusCode: 200, body: ARCHIVE_BYTES } });

    await installer.ensureInstalled();

    expect(repo.upsertActive).toHaveBeenCalledWith(
      expect.objectContaining({ archiveSha256: ARCHIVE_SHA }),
    );
  });

  it('refuses a download whose hash differs: nothing is extracted, stored or left on disk', async () => {
    platform('test-wrong');
    serve({ [ARCHIVE_URL]: { statusCode: 200, body: ARCHIVE_BYTES } });

    await expectRefused(BinaryInstallErrorCode.ARCHIVE_HASH_MISMATCH);
  });

  it.each([
    ['all zeros', 'test-zero'],
    ['empty', 'test-empty'],
    ['too short', 'test-short'],
    ['not hex', 'test-nothex'],
  ])('refuses a pinned hash that is %s before any download', async (_label, key) => {
    platform(key);
    serve({ [ARCHIVE_URL]: { statusCode: 200, body: ARCHIVE_BYTES } });

    await expectRefused(BinaryInstallErrorCode.ARCHIVE_HASH_INVALID);
    expect(requestMock).not.toHaveBeenCalled();
  });

  it.each([
    ['another host', 'https://evil.example.com/llama.tar.gz'],
    ['a look-alike host', 'https://github.com.evil.example.com/llama.tar.gz'],
    ['plain http', 'http://github.com/ggml-org/llama.cpp/llama.tar.gz'],
    ['a loopback address', 'https://127.0.0.1/llama.tar.gz'],
    ['credentials in the URL', 'https://user:pass@github.com/llama.tar.gz'],
  ])('refuses a redirect to %s and never contacts it', async (_label, target) => {
    platform('test-good');
    serve({
      [ARCHIVE_URL]: { statusCode: 302, headers: { location: target } },
      [target]: { statusCode: 200, body: ARCHIVE_BYTES },
    });

    await expectRefused(BinaryInstallErrorCode.DOWNLOAD_HOST_NOT_ALLOWED);
    expect(requestedUrls()).toEqual([ARCHIVE_URL]);
  });

  it('does not put a redirect URL (it carries a signed token) in the error message', async () => {
    platform('test-good');
    serve({
      [ARCHIVE_URL]: {
        statusCode: 302,
        headers: { location: 'https://evil.example.com/x?sig=SECRET-SIGNATURE' },
      },
    });

    const error = (await installer.ensureInstalled().catch((e: unknown) => e)) as Error;

    expect(error.message).not.toContain('SECRET-SIGNATURE');
  });

  it('refuses an endless redirect chain', async () => {
    platform('test-good');
    requestMock.mockImplementation(async () =>
      respond({ statusCode: 302, headers: { location: ARCHIVE_URL } }),
    );

    await expectRefused(BinaryInstallErrorCode.DOWNLOAD_TOO_MANY_REDIRECTS);
    expect(requestMock.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it('refuses a redirect with no location', async () => {
    platform('test-good');
    serve({ [ARCHIVE_URL]: { statusCode: 302 } });

    await expectRefused(BinaryInstallErrorCode.DOWNLOAD_FAILED);
  });

  it('refuses a download that announces more bytes than the cap', async () => {
    platform('test-good');
    serve({
      [ARCHIVE_URL]: {
        statusCode: 200,
        headers: { 'content-length': '999999999' },
        body: ARCHIVE_BYTES,
      },
    });

    await expectRefused(BinaryInstallErrorCode.DOWNLOAD_TOO_LARGE);
  });

  it('refuses a download that streams past the cap even without a content length', async () => {
    platform('test-good');
    serve({ [ARCHIVE_URL]: { statusCode: 200, body: Buffer.alloc(4096, 1) } });

    await expectRefused(BinaryInstallErrorCode.DOWNLOAD_TOO_LARGE);
  });

  it('refuses an error status', async () => {
    platform('test-good');
    serve({ [ARCHIVE_URL]: { statusCode: 404 } });

    await expectRefused(BinaryInstallErrorCode.DOWNLOAD_FAILED);
  });

  it('refuses a redirect whose location is not a valid URL with a typed error, never a raw TypeError', async () => {
    platform('test-good');
    serve({ [ARCHIVE_URL]: { statusCode: 302, headers: { location: 'http://[bad' } } });

    await expectRefused(BinaryInstallErrorCode.DOWNLOAD_HOST_NOT_ALLOWED);
    expect(requestedUrls()).toEqual([ARCHIVE_URL]);
  });

  describe('legacy installs (ADR-263 addendum: reuse only a verified digest)', () => {
    const goodServe = (): void =>
      serve({ [ARCHIVE_URL]: { statusCode: 200, body: ARCHIVE_BYTES } });

    function seedActive(archiveSha256: string): string {
      const binaryPath = path.join(dataDir, 'bin', 'llama-server');
      fs.mkdirSync(path.dirname(binaryPath), { recursive: true });
      fs.writeFileSync(binaryPath, 'legacy-binary');
      repo.findActive.mockResolvedValue({
        id: 'r1',
        version: 'b9095',
        platform: 'test-good',
        binaryPath,
        archiveSha256,
      });
      return binaryPath;
    }

    it.each([
      ['an empty digest (every pre-ADR-263 row)', ''],
      ['a different digest', '1'.repeat(64)],
    ])(
      're-installs through the verified path when the stored row has %s',
      async (_label, stored) => {
        platform('test-good');
        const legacyPath = seedActive(stored);
        goodServe();

        const result = await installer.ensureInstalled();

        expect(requestMock).toHaveBeenCalledTimes(1);
        expect(repo.upsertActive).toHaveBeenCalledWith(
          expect.objectContaining({ archiveSha256: ARCHIVE_SHA }),
        );
        expect(result?.binaryPath).not.toBe(legacyPath);
      },
    );

    it.each([
      ['the same digest', ARCHIVE_SHA],
      ['the same digest in upper case', ARCHIVE_SHA.toUpperCase()],
    ])('reuses an install whose stored row has %s without downloading', async (_label, stored) => {
      platform('test-good');
      const binaryPath = seedActive(stored);
      goodServe();

      const result = await installer.ensureInstalled();

      expect(result?.binaryPath).toBe(binaryPath);
      expect(requestMock).not.toHaveBeenCalled();
      expect(repo.upsertActive).not.toHaveBeenCalled();
    });

    it('never reuses a legacy row when the pinned hash itself is invalid (empty equals empty)', async () => {
      platform('test-empty');
      repo.findActive.mockResolvedValue({
        id: 'r1',
        version: 'b9095',
        platform: 'test-empty',
        binaryPath: path.join(dataDir, 'bin', 'llama-server'),
        archiveSha256: '',
      });
      fs.mkdirSync(path.join(dataDir, 'bin'), { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'bin', 'llama-server'), 'legacy-binary');

      await expect(installer.ensureInstalled()).rejects.toMatchObject({
        code: BinaryInstallErrorCode.ARCHIVE_HASH_INVALID,
      });
    });

    it('reports a verified active install through findVerifiedActive and a legacy one as none', async () => {
      platform('test-good');
      const binaryPath = seedActive(ARCHIVE_SHA);
      await expect(installer.findVerifiedActive()).resolves.toMatchObject({ binaryPath });

      seedActive('');
      await expect(installer.findVerifiedActive()).resolves.toBeNull();
    });
  });

  describe('staging, stale files and concurrency', () => {
    const goodServe = (): void =>
      serve({ [ARCHIVE_URL]: { statusCode: 200, body: ARCHIVE_BYTES } });

    it('extracts into a staging directory, never into the shared bin/, and points at the binary inside the install directory', async () => {
      platform('test-good');
      goodServe();
      const dests: string[] = [];
      (extractArchive as Mock).mockImplementation(async (_a: string, dest: string) => {
        dests.push(dest);
        fs.mkdirSync(path.join(dest, 'build', 'bin'), { recursive: true });
        fs.writeFileSync(path.join(dest, 'build', 'bin', 'llama-server'), 'binary');
        fs.writeFileSync(path.join(dest, 'build', 'bin', 'libllama.so'), 'lib');
      });

      const result = await installer.ensureInstalled();

      const binDir = path.join(dataDir, 'bin');
      expect(dests).toHaveLength(1);
      const staging = dests[0] ?? '';
      expect(path.resolve(staging)).not.toBe(path.resolve(binDir));
      expect(path.dirname(path.resolve(staging))).toBe(path.resolve(binDir));
      // The staging directory is gone, the install directory holds the binary AND its sibling libraries.
      expect(fs.existsSync(staging)).toBe(false);
      expect(result?.binaryPath).toBe(
        path.join(binDir, 'b9095-test-good', 'build', 'bin', 'llama-server'),
      );
      expect(fs.readFileSync(result?.binaryPath ?? '', 'utf8')).toBe('binary');
      expect(fs.existsSync(path.join(path.dirname(result?.binaryPath ?? ''), 'libllama.so'))).toBe(
        true,
      );
      expect(binDirEntries()).toEqual(['b9095-test-good']);
    });

    it('a failed or partial extract leaves nothing behind and records nothing', async () => {
      platform('test-good');
      goodServe();
      (extractArchive as Mock).mockImplementation(async (_a: string, dest: string) => {
        fs.writeFileSync(path.join(dest, 'llama-server'), 'half');
        throw new Error('tar: unexpected end of file');
      });

      await expect(installer.ensureInstalled()).rejects.toThrow('unexpected end of file');

      expect(repo.upsertActive).not.toHaveBeenCalled();
      expect(binDirEntries()).toEqual([]);
      expect(
        fs.existsSync(path.join(dataDir, 'tmp')) ? fs.readdirSync(path.join(dataDir, 'tmp')) : [],
      ).toEqual([]);
    });

    it('never picks a stale binary left in bin/ by an earlier install or a failed extract', async () => {
      platform('test-good');
      goodServe();
      const binDir = path.join(dataDir, 'bin');
      fs.mkdirSync(path.join(binDir, 'old', 'nested'), { recursive: true });
      fs.writeFileSync(path.join(binDir, 'llama-server'), 'stale-root');
      fs.writeFileSync(path.join(binDir, 'old', 'nested', 'llama-server'), 'stale-nested');
      (extractArchive as Mock).mockImplementation(async (_a: string, dest: string) => {
        fs.mkdirSync(path.join(dest, 'fresh'), { recursive: true });
        fs.writeFileSync(path.join(dest, 'fresh', 'llama-server'), 'fresh-binary');
      });

      const result = await installer.ensureInstalled();

      expect(fs.readFileSync(result?.binaryPath ?? '', 'utf8')).toBe('fresh-binary');
      expect(result?.binaryPath).toContain('b9095-test-good');
    });

    it('fails when the archive holds no llama-server, even if one sits in bin/', async () => {
      platform('test-good');
      goodServe();
      fs.mkdirSync(path.join(dataDir, 'bin'), { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'bin', 'llama-server'), 'stale-root');
      (extractArchive as Mock).mockImplementation(async (_a: string, dest: string) => {
        fs.writeFileSync(path.join(dest, 'README.txt'), 'nothing here');
      });

      await expect(installer.ensureInstalled()).rejects.toThrow('not found');
      expect(repo.upsertActive).not.toHaveBeenCalled();
      expect(binDirEntries()).toEqual(['llama-server']);
    });

    it('two concurrent installs share one download, one extract and one record', async () => {
      platform('test-good');
      goodServe();

      const [a, b] = await Promise.all([installer.ensureInstalled(), installer.ensureInstalled()]);

      expect(requestMock).toHaveBeenCalledTimes(1);
      expect(extractArchive).toHaveBeenCalledTimes(1);
      expect(repo.upsertActive).toHaveBeenCalledTimes(1);
      expect(a).toEqual(b);
    });

    it('lets a later install run again after a failure and after a success', async () => {
      platform('test-good');
      requestMock.mockImplementationOnce(async () => respond({ statusCode: 500 }));
      await expect(installer.ensureInstalled()).rejects.toMatchObject({
        code: BinaryInstallErrorCode.DOWNLOAD_FAILED,
      });

      goodServe();
      await expect(installer.ensureInstalled()).resolves.toMatchObject({ version: 'b9095' });
      expect(requestMock).toHaveBeenCalledTimes(2);
    });
  });

  it('returns null for a platform with no pinned release and contacts nothing', async () => {
    platform('aix-ppc');

    await expect(installer.ensureInstalled()).resolves.toBeNull();
    expect(requestMock).not.toHaveBeenCalled();
  });
});
