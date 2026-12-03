// Before anything of an account is removed, auth-service is asked whether it is really gone
// (ADR-266). Real HTTP against a local server; only a clear "no such user" counts as gone.

import * as http from 'node:http';
import { type AddressInfo } from 'node:net';
import { vi } from 'vitest';
import { AccountExistenceClient } from '../clients/account-existence.client';
import { AccountStanding } from '../enums/account-standing.enum';

const { config } = vi.hoisted(() => ({
  config: { AUTH_SERVICE_URL: '', INTER_SERVICE_AUTH_TOKEN: 'unit-test-service-token' },
}));

vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: () => config } }));

describe('asking auth-service whether an account is gone', () => {
  let server: http.Server;
  let reply: { status: number; body: unknown };
  let seen: { url?: string; authorization?: string };
  const client = new AccountExistenceClient();

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      seen = { url: request.url, authorization: request.headers.authorization };
      response.writeHead(reply.status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(reply.body));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    config.AUTH_SERVICE_URL = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(() => {
    server.close();
  });

  it('calls the identity route with the service token', async () => {
    reply = { status: 200, body: { firstName: null, lastName: null } };

    await client.standing('user/1');

    expect(seen).toEqual({
      url: '/api/v1/internal/users/user%2F1/identity',
      authorization: 'Service unit-test-service-token',
    });
  });

  it.each([
    [404, { statusCode: 404, code: 'ENTITY_NOT_FOUND' }, AccountStanding.GONE],
    [200, { firstName: 'A', lastName: null }, AccountStanding.EXISTS],
    [404, { statusCode: 404, message: 'Cannot GET /nowhere' }, AccountStanding.UNKNOWN],
    [401, { statusCode: 401 }, AccountStanding.UNKNOWN],
    [500, { statusCode: 500 }, AccountStanding.UNKNOWN],
    [200, { ok: true }, AccountStanding.UNKNOWN],
  ])('reads %i %o as %s', async (status, body, standing) => {
    reply = { status, body };

    await expect(client.standing('user-1')).resolves.toBe(standing);
  });

  it('is unknown when auth-service cannot be reached', async () => {
    const url = config.AUTH_SERVICE_URL;
    config.AUTH_SERVICE_URL = 'http://127.0.0.1:1';

    await expect(client.standing('user-1')).resolves.toBe(AccountStanding.UNKNOWN);

    config.AUTH_SERVICE_URL = url;
  });
});
