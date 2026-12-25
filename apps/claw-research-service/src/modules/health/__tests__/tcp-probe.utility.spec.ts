import { createServer, type Server } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { probeTcpPort } from '../utilities/tcp-probe.utility';

describe('probeTcpPort', () => {
  let server: Server;
  let port = 0;

  beforeAll(async () => {
    server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    port = typeof address === 'object' && address !== null ? address.port : 0;
  });

  afterAll(() => {
    server.close();
  });

  it('is true while something listens', async () => {
    await expect(probeTcpPort('127.0.0.1', port, 1_000)).resolves.toBe(true);
  });

  it('is false on a closed port and on a name that does not resolve', async () => {
    await new Promise((resolve) => server.close(resolve));

    await expect(probeTcpPort('127.0.0.1', port, 1_000)).resolves.toBe(false);
    await expect(probeTcpPort('no-such-host.invalid', 1, 1_000)).resolves.toBe(false);
  });
});
