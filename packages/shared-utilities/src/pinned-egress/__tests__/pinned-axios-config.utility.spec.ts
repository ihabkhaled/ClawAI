import http from 'node:http';
import type { AddressInfo, LookupFunction } from 'node:net';

import axios from 'axios';

import { resetInternalHostAllowlist } from '../../http-client/internal-hosts.utility';
import { pinnedAxiosConfig } from '../pinned-axios-config.utility';
import { PinnedEgressErrorCode } from '../pinned-egress-error-code.enum';
import type { AddressResolver } from '../pinned-egress.types';

/**
 * Real axios, real sockets. `.1` is the machine the check approved and `.2` the one an attacker
 * wants reached. A fake resolver is the only DNS these tests use.
 */
const FIRST = '127.0.0.1';
const SECOND = '127.0.0.2';
const NAME = 'connector-base.example.com';

const seen: string[] = [];
let first: http.Server;
let second: http.Server;
let port = 0;

function handler(machine: string): http.RequestListener {
  return (request, reply) => {
    seen.push(`${machine} ${request.method ?? ''} ${request.url ?? ''}`);
    if (request.url === '/redirect') {
      reply.writeHead(302, { location: `http://${SECOND}:${String(port)}/stolen` });
      reply.end();
      return;
    }
    if (request.url === '/refused') {
      reply.writeHead(402, { 'content-type': 'application/json' });
      reply.end(JSON.stringify({ error: { message: 'no credit' } }));
      return;
    }
    reply.writeHead(200, { 'content-type': 'application/json' });
    reply.end(JSON.stringify({ machine }));
  };
}

function listen(server: http.Server, host: string, wanted: number): Promise<number> {
  return new Promise((resolve) => {
    server.listen(wanted, host, () => resolve((server.address() as AddressInfo).port));
  });
}

function answers(...table: readonly (readonly string[])[]): AddressResolver {
  let call = 0;
  return vi.fn(async () => {
    const answer = table[Math.min(call, table.length - 1)] ?? [];
    call += 1;
    return answer;
  });
}

const urlFor = (path: string): string => `http://${NAME}:${String(port)}${path}`;

beforeAll(async () => {
  first = http.createServer(handler(FIRST));
  second = http.createServer(handler(SECOND));
  port = await listen(first, FIRST, 0);
  await listen(second, SECOND, port);
});

afterAll(() => {
  first.closeAllConnections();
  second.closeAllConnections();
  first.close();
  second.close();
});

beforeEach(() => {
  seen.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetInternalHostAllowlist();
});

describe('pinnedAxiosConfig', () => {
  it('leaves a host the platform chose to the ordinary client and resolves nothing', async () => {
    vi.stubEnv('EXAMPLE_SERVICE_URL', `http://${NAME}:${String(port)}`);
    resetInternalHostAllowlist();
    const resolve = answers([FIRST]);

    await expect(pinnedAxiosConfig(urlFor('/ok'), { resolve })).resolves.toEqual({});
    expect(resolve).not.toHaveBeenCalled();
  });

  it('connects to the checked address and never asks for the name again', async () => {
    const resolve = answers([FIRST], [SECOND]);

    const config = await pinnedAxiosConfig(urlFor('/ok'), { resolve });
    const response = await axios.get(urlFor('/ok'), config);

    expect(response.data).toEqual({ machine: FIRST });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([`${FIRST} GET /ok`]);
  });

  it('does not reuse a pooled socket that another caller opened elsewhere', async () => {
    const elsewhere: LookupFunction = (_host, options, callback) => {
      if (options.all === true) {
        callback(null, [{ address: SECOND, family: 4 }]);
        return;
      }
      callback(null, SECOND, 4);
    };
    await new Promise<void>((done, fail) => {
      http
        .get(urlFor('/warm'), { lookup: elsewhere }, (reply) => {
          reply.resume();
          reply.on('end', () => setImmediate(done));
        })
        .on('error', fail);
    });
    seen.length = 0;

    const config = await pinnedAxiosConfig(urlFor('/ok'), { resolve: answers([FIRST]) });
    await axios.post(urlFor('/ok'), { a: 1 }, config);

    expect(seen).toEqual([`${FIRST} POST /ok`]);
  });

  it.each([
    ['AWS and GCP', '169.254.169.254'],
    ['AWS ECS', '169.254.170.2'],
    ['IPv6 mapped', '::ffff:169.254.169.254'],
  ])('refuses a name resolving to a metadata address (%s)', async (_label, address) => {
    await expect(
      pinnedAxiosConfig(urlFor('/ok'), { resolve: answers([address]) }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.METADATA_ADDRESS });
    expect(seen).toEqual([]);
  });

  it('refuses the whole name when one of several answers is metadata', async () => {
    await expect(
      pinnedAxiosConfig(urlFor('/ok'), { resolve: answers([FIRST, '169.254.169.254']) }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.METADATA_ADDRESS });
  });

  it('refuses a metadata IP literal without any lookup', async () => {
    const resolve = answers([FIRST]);

    await expect(
      pinnedAxiosConfig('http://169.254.169.254/latest', { resolve }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.METADATA_ADDRESS });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('reports a name that does not resolve as ENOTFOUND, which the callers classify', async () => {
    await expect(pinnedAxiosConfig(urlFor('/ok'), { resolve: answers([]) })).rejects.toMatchObject({
      code: 'ENOTFOUND',
    });
  });

  it('follows no redirect', async () => {
    const config = await pinnedAxiosConfig(urlFor('/redirect'), { resolve: answers([FIRST]) });

    await expect(axios.get(urlFor('/redirect'), config)).rejects.toMatchObject({
      response: { status: 302 },
    });
    expect(seen).toEqual([`${FIRST} GET /redirect`]);
  });

  it('ignores an environment proxy, which would resolve the name itself', async () => {
    vi.stubEnv('HTTP_PROXY', `http://${SECOND}:${String(port)}`);
    vi.stubEnv('http_proxy', `http://${SECOND}:${String(port)}`);

    const config = await pinnedAxiosConfig(urlFor('/ok'), { resolve: answers([FIRST]) });
    await axios.get(urlFor('/ok'), config);

    expect(seen).toEqual([`${FIRST} GET /ok`]);
  });

  it("keeps axios's error shape for a refusing provider", async () => {
    const config = await pinnedAxiosConfig(urlFor('/refused'), { resolve: answers([FIRST]) });

    await expect(axios.post(urlFor('/refused'), {}, config)).rejects.toMatchObject({
      response: { status: 402, data: { error: { message: 'no credit' } } },
    });
  });

  it('pins https the same way', async () => {
    const config = await pinnedAxiosConfig(`https://${NAME}/v1`, { resolve: answers([FIRST]) });

    expect(config.httpsAgent).toBeDefined();
    expect(config.proxy).toBe(false);
    expect(config.maxRedirects).toBe(0);
  });
});
