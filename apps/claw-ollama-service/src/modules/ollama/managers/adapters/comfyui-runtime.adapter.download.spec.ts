/* eslint-disable security/detect-non-literal-fs-filename -- every path is inside a temp dir this spec made */
import { vi } from 'vitest';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type * as SharedUtilities from '@claw/shared-utilities';
import type * as FsPromises from 'node:fs/promises';
import type * as VerifiedWeightsUtility from '../../utilities/verified-weights-download.utility';
import { ComfyUIModelType } from '../../../../common/enums';
import { InsufficientDiskSpaceException } from '../../../../common/errors';
import { ComfyUIRuntimeAdapter } from './comfyui-runtime.adapter';

// Real adapter entry (pullModel), real pinnedFetch, a real HTTP server on the loopback.
// Only two seams are swapped: the registry (one descriptor aimed at the fake server and a host
// rule that accepts only the fake server's own name) and pinnedFetch's private-address refusal,
// which exists to keep production off the loopback and would otherwise keep this test off it too.
const { mockClient, hostRule } = vi.hoisted(() => ({
  mockClient: { get: vi.fn() },
  hostRule: { allowedHostname: '127.0.0.1' },
}));

vi.mock('@common/utilities', () => ({
  createHttpClient: vi.fn(() => mockClient),
}));

vi.mock('@claw/shared-utilities', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedUtilities>();
  return {
    ...actual,
    pinnedFetch: (input: string | URL, init?: RequestInit, options?: object) =>
      actual.pinnedFetch(input, init, { ...options, allowPrivate: true }),
  };
});

const { fsFault } = vi.hoisted(() => ({
  fsFault: { freeBytes: null as number | null, truncateAfterStream: false },
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  return {
    ...actual,
    statfs: async (path: string, options?: object) =>
      fsFault.freeBytes === null
        ? actual.statfs(path, options as never)
        : { bsize: 1, bavail: fsFault.freeBytes },
  };
});

vi.mock('../../utilities/verified-weights-download.utility', async (importOriginal) => {
  const actual = await importOriginal<typeof VerifiedWeightsUtility>();
  return {
    ...actual,
    streamVerifiedToFile: async (...args: Parameters<typeof actual.streamVerifiedToFile>) => {
      const written = await actual.streamVerifiedToFile(...args);
      if (fsFault.truncateAfterStream) {
        // The stream hashed fine, then the file on disk is damaged before the rename.
        const { truncate } = await import('node:fs/promises');
        await truncate(args[1], 10);
      }
      return written;
    },
  };
});

const tempRoot = { path: '' };

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn().mockImplementation(() => ({
      COMFYUI_BASE_URL: 'http://comfyui:8188',
      COMFYUI_MODELS_PATH: tempRoot.path,
    })),
  },
}));

const testDescriptor = {
  url: '',
  filename: 'fake.safetensors',
  modelType: ComfyUIModelType.CHECKPOINTS,
  sha256: '',
  sizeBytes: 0,
};

vi.mock('../../constants/comfyui-downloads.constants', () => ({
  COMFYUI_DOWNLOAD_HOSTS: new Set<string>(),
  getComfyUIDownloadDescriptor: (name: string) => (name === 'fake' ? testDescriptor : undefined),
  isComfyUIDownloadUrlAllowed: (url: URL) => url.hostname === hostRule.allowedHostname,
}));

const WEIGHTS = Buffer.from('SAFETENSORS-FAKE-WEIGHTS-'.repeat(2000));
const WEIGHTS_SHA256 = createHash('sha256').update(WEIGHTS).digest('hex');

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

describe('ComfyUIRuntimeAdapter weight download is verified', () => {
  let server: Server;
  let origin = '';
  let requests: string[] = [];
  let handler: Handler = (_request, response) => {
    response.end();
  };

  beforeAll(async () => {
    server = createServer((request, response) => {
      requests.push(request.url ?? '');
      handler(request, response);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    server.close();
    await once(server, 'close');
  });

  beforeEach(async () => {
    tempRoot.path = await mkdtemp(join(tmpdir(), 'comfyui-download-'));
    requests = [];
    hostRule.allowedHostname = '127.0.0.1';
    fsFault.freeBytes = null;
    fsFault.truncateAfterStream = false;
    mockClient.get.mockResolvedValue({ data: {} });
    testDescriptor.url = `${origin}/weights/fake.safetensors`;
    testDescriptor.sha256 = WEIGHTS_SHA256;
    testDescriptor.sizeBytes = WEIGHTS.length;
    handler = (_request, response) => {
      response.writeHead(200, { 'content-length': String(WEIGHTS.length) });
      response.end(WEIGHTS);
    };
  });

  afterEach(async () => {
    await rm(tempRoot.path, { recursive: true, force: true });
  });

  const target = (): string => join(tempRoot.path, 'checkpoints', 'fake.safetensors');

  async function leftovers(): Promise<string[]> {
    try {
      return await readdir(join(tempRoot.path, 'checkpoints'));
    } catch {
      return [];
    }
  }

  it('installs the file when the streamed sha256 matches the pinned one', async () => {
    const info = await new ComfyUIRuntimeAdapter().pullModel('fake:latest');

    expect(info).toEqual({ status: 'success', total: WEIGHTS.length, completed: WEIGHTS.length });
    expect((await readFile(target())).equals(WEIGHTS)).toBe(true);
    expect(await leftovers()).toEqual(['fake.safetensors']);
  });

  it('follows a redirect that stays on an allowed host', async () => {
    handler = (request, response) => {
      if (request.url === '/weights/fake.safetensors') {
        response.writeHead(302, { location: '/cdn/blob' });
        response.end();
        return;
      }
      response.writeHead(200);
      response.end(WEIGHTS);
    };

    await new ComfyUIRuntimeAdapter().pullModel('fake:latest');

    expect(requests).toEqual(['/weights/fake.safetensors', '/cdn/blob']);
    expect(existsSync(target())).toBe(true);
  });

  it('refuses a swapped file (wrong sha256), removes the partial file and installs nothing', async () => {
    handler = (_request, response) => {
      response.writeHead(200);
      response.end(Buffer.alloc(WEIGHTS.length, 0x41));
    };

    await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(/sha256/i);

    expect(existsSync(target())).toBe(false);
    expect(await leftovers()).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it('refuses a truncated file and removes it', async () => {
    handler = (_request, response) => {
      response.writeHead(200);
      response.end(WEIGHTS.subarray(0, WEIGHTS.length - 10));
    };

    await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(/size/i);

    expect(await leftovers()).toEqual([]);
  });

  it('refuses a body larger than the declared size and stops reading it', async () => {
    testDescriptor.sizeBytes = 1000;
    const oversize = Buffer.alloc(3 * 1024 * 1024, 0x42);
    handler = (_request, response) => {
      response.writeHead(200);
      response.end(oversize);
    };

    await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(
      /larger than/i,
    );

    expect(await leftovers()).toEqual([]);
  });

  it('refuses a redirect to a host that is not an allowed one, without calling it', async () => {
    handler = (_request, response) => {
      response.writeHead(302, { location: `http://localhost:${origin.split(':')[2] ?? ''}/evil` });
      response.end();
    };

    await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(
      /not an allowed/i,
    );

    expect(requests).toEqual(['/weights/fake.safetensors']);
    expect(await leftovers()).toEqual([]);
  });

  it('refuses an endless redirect chain after a bounded number of hops', async () => {
    handler = (_request, response) => {
      response.writeHead(302, { location: `/loop/${String(requests.length)}` });
      response.end();
    };

    await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(
      /too many redirects/i,
    );

    expect(requests.length).toBeLessThanOrEqual(10);
    expect(await leftovers()).toEqual([]);
  });

  it('refuses an HTTP error answer and makes exactly one attempt', async () => {
    handler = (_request, response) => {
      response.writeHead(503);
      response.end('busy');
    };

    await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(/HTTP 503/);

    expect(requests).toHaveLength(1);
    expect(await leftovers()).toEqual([]);
  });

  it('refuses to install, without any request, an entry that has no pinned sha256', async () => {
    testDescriptor.sha256 = '';

    await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(
      /no pinned sha256/i,
    );

    expect(requests).toEqual([]);
    expect(await leftovers()).toEqual([]);
  });

  it('refuses to install an entry whose sha256 is not 64 lowercase hex characters', async () => {
    testDescriptor.sha256 = WEIGHTS_SHA256.toUpperCase();

    await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(
      /no pinned sha256/i,
    );

    expect(requests).toEqual([]);
  });

  describe('two pulls of the same file (review RV-W)', () => {
    it('runs one download for two simultaneous pulls and leaves one intact verified file', async () => {
      handler = (_request, response) => {
        response.writeHead(200, { 'content-length': String(WEIGHTS.length) });
        const half = Math.floor(WEIGHTS.length / 2);
        response.write(WEIGHTS.subarray(0, half));
        setTimeout(() => {
          response.end(WEIGHTS.subarray(half));
        }, 150);
      };
      const first = new ComfyUIRuntimeAdapter();
      const second = new ComfyUIRuntimeAdapter();

      const results = await Promise.allSettled([
        first.pullModel('fake:latest'),
        second.pullModel('fake:latest'),
      ]);

      expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
      expect(requests).toHaveLength(1);
      expect((await readFile(target())).equals(WEIGHTS)).toBe(true);
      expect(await leftovers()).toEqual(['fake.safetensors']);
    });

    it('lets a later pull start a fresh download once the first one ended with an error', async () => {
      handler = (_request, response) => {
        response.writeHead(503);
        response.end('busy');
      };
      await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(
        /HTTP 503/,
      );
      handler = (_request, response) => {
        response.writeHead(200);
        response.end(WEIGHTS);
      };

      await new ComfyUIRuntimeAdapter().pullModel('fake:latest');

      expect(requests).toHaveLength(2);
      expect(existsSync(target())).toBe(true);
    });

    it('refuses to rename a file whose size on disk differs from the pinned size', async () => {
      fsFault.truncateAfterStream = true;

      await expect(new ComfyUIRuntimeAdapter().pullModel('fake:latest')).rejects.toThrow(
        /on disk/i,
      );

      expect(existsSync(target())).toBe(false);
      expect(await leftovers()).toEqual([]);
    });
  });

  describe('an already-present file', () => {
    async function plant(size: number): Promise<void> {
      await mkdir(join(tempRoot.path, 'checkpoints'), { recursive: true });
      await writeFile(target(), Buffer.alloc(size, 0x43));
    }

    it('is skipped only when its size equals the pinned size', async () => {
      await plant(WEIGHTS.length);

      const info = await new ComfyUIRuntimeAdapter().pullModel('fake:latest');

      expect(info).toEqual({ status: 'success', total: WEIGHTS.length, completed: WEIGHTS.length });
      expect(requests).toEqual([]);
    });

    it('is downloaded again through the verified path when its size is wrong', async () => {
      await plant(WEIGHTS.length - 7);

      const info = await new ComfyUIRuntimeAdapter().pullModel('fake:latest');

      expect(info.completed).toBe(WEIGHTS.length);
      expect(requests).toHaveLength(1);
      expect((await readFile(target())).equals(WEIGHTS)).toBe(true);
    });

    it('is downloaded again when it is larger than the pinned size', async () => {
      await plant(WEIGHTS.length + 7);

      await new ComfyUIRuntimeAdapter().pullModel('fake:latest');

      expect(requests).toHaveLength(1);
      expect((await stat(target())).size).toBe(WEIGHTS.length);
    });
  });

  describe('free disk space and stale partial files', () => {
    it('refuses with a typed error, before any request, when free space is below size plus margin', async () => {
      fsFault.freeBytes = WEIGHTS.length;

      const pull = new ComfyUIRuntimeAdapter().pullModel('fake:latest');

      await expect(pull).rejects.toBeInstanceOf(InsufficientDiskSpaceException);
      expect(requests).toEqual([]);
      expect(await leftovers()).toEqual([]);
    });

    it('downloads when free space covers size plus margin', async () => {
      fsFault.freeBytes = WEIGHTS.length + 1024 * 1024 * 1024;

      await new ComfyUIRuntimeAdapter().pullModel('fake:latest');

      expect(requests).toHaveLength(1);
    });

    it('deletes stale partial files of the same target, and only those', async () => {
      const dir = join(tempRoot.path, 'checkpoints');
      await mkdir(dir, { recursive: true });
      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      const staleOwn = join(dir, 'fake.safetensors.aaaa.partial');
      const staleLegacy = join(dir, 'fake.safetensors.partial');
      const freshOwn = join(dir, 'fake.safetensors.bbbb.partial');
      const staleOther = join(dir, 'other.safetensors.cccc.partial');
      const unrelated = join(dir, 'fake.safetensors.keep');
      for (const file of [staleOwn, staleLegacy, freshOwn, staleOther, unrelated]) {
        await writeFile(file, 'x');
      }
      for (const file of [staleOwn, staleLegacy, staleOther, unrelated]) {
        await utimes(file, twoDaysAgo, twoDaysAgo);
      }

      await new ComfyUIRuntimeAdapter().pullModel('fake:latest');

      expect((await leftovers()).sort()).toEqual(
        [
          'fake.safetensors',
          'fake.safetensors.bbbb.partial',
          'fake.safetensors.keep',
          'other.safetensors.cccc.partial',
        ].sort(),
      );
    });
  });
});
