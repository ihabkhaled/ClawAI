import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';

import { pinoHttp } from 'pino-http';

import { highlightMediaSafeRequestLog } from '../utilities/highlight-media-log.utility';

// The real HTTP logger of the service, with the serializer app.module is meant to set.

async function logOf(path: string, referer: string, safe: boolean): Promise<string> {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done): void {
      lines.push(chunk.toString('utf8'));
      done();
    },
  });
  const logger = pinoHttp(safe ? { serializers: { req: highlightMediaSafeRequestLog } } : {}, sink);
  const server = createServer((request, response) => {
    logger(request, response);
    response.end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve, reject) => {
    get({ host: '127.0.0.1', port, path, headers: { referer } }, (incoming) => {
      incoming.resume();
      incoming.on('end', resolve);
    }).on('error', reject);
  });
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return lines.join('');
}

const TOKEN = 'eyJ1IjoiYWxpY2UifQ.c2lnbmF0dXJl';
const PATH = `/api/v1/highlights/media/${TOKEN}`;

describe('the media token in the HTTP log', () => {
  it('would be logged without the serializer', async () => {
    await expect(logOf(PATH, 'https://claw.local/', false)).resolves.toContain(TOKEN);
  });

  it('is cut from the URL and the referrer with it', async () => {
    const log = await logOf(PATH, `https://claw.local${PATH}`, true);
    expect(log).toContain('/api/v1/highlights/media/[REDACTED]');
    expect(log).not.toContain(TOKEN);
  });
});
