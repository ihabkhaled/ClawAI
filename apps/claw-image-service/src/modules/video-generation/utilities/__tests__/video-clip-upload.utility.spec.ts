import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { uploadVideoClip } from '../video-clip-upload.utility';

vi.mock('@common/utilities', () => ({ buildInterServiceAuthHeader: () => 'Service tok' }));
vi.mock('@claw/shared-utilities', () => ({
  assertSafeRequestUrl: (url: string) => new URL(url),
  declaredHost: (url: string) => new Set([new URL(url).hostname]),
}));

type Seen = { url: string; headers: IncomingHttpHeaders; bytes: number };

let server: Server;
let seen: Seen | undefined;
let reply: { status: number; body: string; readBody: boolean };

const clipOf = (size: number, sizeBytes = size) => ({
  sizeBytes,
  open: () => Readable.from([Buffer.alloc(size, 5)]),
  dispose: () => Promise.resolve(),
});
const target = { userId: 'user-1', filename: 'clip.mp4', mimeType: 'video/mp4' };

describe('uploadVideoClip', () => {
  beforeEach(async () => {
    seen = undefined;
    reply = { status: 201, body: JSON.stringify({ fileId: 'file-9' }), readBody: true };
    server = createServer((request, response) => {
      let bytes = 0;
      const answer = (): void => {
        seen = { url: request.url ?? '', headers: request.headers, bytes };
        response.writeHead(reply.status, { 'content-type': 'application/json' });
        response.end(reply.body);
      };
      if (!reply.readBody) {
        answer();
        return;
      }
      request.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
      });
      request.on('end', answer);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      FILE_SERVICE_URL: `http://127.0.0.1:${String(port)}`,
    } as unknown as ReturnType<typeof AppConfig.get>);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise((resolve) => server.close(resolve));
  });

  it('sends the clip as raw bytes with its size and class, and returns the file id', async () => {
    await expect(uploadVideoClip(clipOf(5_000), target)).resolves.toBe('file-9');

    expect(seen?.bytes).toBe(5_000);
    expect(seen?.headers['content-type']).toBe('application/octet-stream');
    expect(seen?.headers['content-length']).toBe('5000');
    expect(seen?.headers['x-scan-size']).toBe('5000');
    expect(seen?.headers['x-scan-media-class']).toBe('video');
    expect(seen?.headers['authorization']).toBe('Service tok');
    expect(seen?.url).toContain('/api/v1/internal/files/store-generated-video-stream?');
    expect(seen?.url).toContain('userId=user-1');
  });

  it('rejects with the status only when file-service refuses the clip', async () => {
    reply = { status: 422, body: JSON.stringify({ message: 'secret detail' }), readBody: true };

    const failure = await uploadVideoClip(clipOf(100), target).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain('422');
    expect((failure as Error).message).not.toContain('secret');
  });

  it('rejects when the answer carries no file id', async () => {
    reply = { status: 201, body: '{}', readBody: true };

    await expect(uploadVideoClip(clipOf(100), target)).rejects.toThrow('status 201');
  });

  it('rejects a clip that changed size while it was sent', async () => {
    reply = { status: 400, body: '{}', readBody: true };

    await expect(uploadVideoClip(clipOf(100, 200), target)).rejects.toThrow();
  });

  it('takes an early refusal that does not read the body', async () => {
    reply = { status: 413, body: '{}', readBody: false };

    await expect(uploadVideoClip(clipOf(1_000_000), target)).rejects.toThrow('413');
  });
});
