import { Logger } from '@nestjs/common';

import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import {
  buildEgress,
  okReply,
  RecordingTransport,
} from '../../egress/__tests__/egress-test-doubles';
import { OAuthTokenClient } from '../clients/oauth-token.client';
import { type OAuthTokenError } from '../errors/oauth-token.error';
import { type OAuthClientConfig } from '../types/oauth.types';
import { buildAuthorizeUrl } from '../utilities/build-authorize-url.utility';
import { ACCESS, CONFIG, REFRESH } from './oauth-fixtures';

const SECRET = 'fixture-client-secret-NOT-REAL-7';
const TOKEN_BODY = JSON.stringify({
  access_token: ACCESS,
  refresh_token: REFRESH,
  expires_in: 3600,
});
const EXCHANGE = {
  code: 'code-SENTINEL',
  verifier: 'verifier-SENTINEL',
  redirectUri: 'https://claw.local/api/v1/plugins/oauth/callback',
};

const confidential = (extra: Partial<OAuthClientConfig> = {}): OAuthClientConfig => ({
  ...CONFIG,
  clientSecret: SECRET,
  tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_POST,
  ...extra,
});

function build(replies = [okReply(TOKEN_BODY)]) {
  const transport = new RecordingTransport(replies);
  return { client: new OAuthTokenClient(buildEgress(undefined, transport).egress), transport };
}

const formOf = (transport: RecordingTransport) =>
  Object.fromEntries(new URLSearchParams(transport.sent[0]?.body));

describe('OAuthTokenClient with a client secret', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('client_secret_post: sends the secret in the form on exchange and on refresh', async () => {
    const { client, transport } = build();

    await client.exchangeCode(confidential(), EXCHANGE);
    await client.refresh(confidential(), REFRESH);

    const first = Object.fromEntries(new URLSearchParams(transport.sent[0]?.body));
    const second = Object.fromEntries(new URLSearchParams(transport.sent[1]?.body));
    expect(first).toMatchObject({
      client_id: 'client-abc',
      client_secret: SECRET,
      code_verifier: 'verifier-SENTINEL',
    });
    expect(second).toMatchObject({
      client_id: 'client-abc',
      client_secret: SECRET,
      grant_type: 'refresh_token',
    });
    expect(transport.sent[0]?.headers['authorization']).toBeUndefined();
  });

  it('client_secret_basic: sends the secret only in the Authorization header', async () => {
    const { client, transport } = build();

    await client.exchangeCode(
      confidential({ tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_BASIC }),
      EXCHANGE,
    );

    const expected = Buffer.from(`client-abc:${SECRET}`).toString('base64');
    expect(transport.sent[0]?.headers['authorization']).toBe(`Basic ${expected}`);
    expect(transport.sent[0]?.body).not.toContain(SECRET);
    expect(formOf(transport)['client_id']).toBeUndefined();
  });

  it('form-encodes an id and secret that hold reserved characters before the Basic header is made', async () => {
    const { client, transport } = build();

    await client.exchangeCode(
      {
        ...confidential({ tokenAuthMethod: OAuthTokenAuthMethod.CLIENT_SECRET_BASIC }),
        clientSecret: 'a:b c+d',
      },
      EXCHANGE,
    );

    const header = transport.sent[0]?.headers['authorization'] ?? '';
    expect(Buffer.from(header.replace('Basic ', ''), 'base64').toString()).toBe(
      'client-abc:a%3Ab%20c%2Bd',
    );
  });

  it('none: a public client sends its id and never a secret, even if one is present', async () => {
    const { client, transport } = build();

    await client.exchangeCode(
      confidential({ tokenAuthMethod: OAuthTokenAuthMethod.NONE }),
      EXCHANGE,
    );

    expect(transport.sent[0]?.body).not.toContain(SECRET);
    expect(formOf(transport)['client_id']).toBe('client-abc');
  });

  it('a config with no method (the old public client) behaves exactly as before', async () => {
    const { client, transport } = build();

    await client.exchangeCode(CONFIG, EXCHANGE);

    expect(formOf(transport)).toEqual({
      grant_type: 'authorization_code',
      code: 'code-SENTINEL',
      code_verifier: 'verifier-SENTINEL',
      redirect_uri: EXCHANGE.redirectUri,
      client_id: 'client-abc',
    });
  });

  it('leaves the verifier out when the provider rejects PKCE', async () => {
    const { client, transport } = build();

    await client.exchangeCode(confidential({ usePkce: false }), EXCHANGE);

    expect(formOf(transport)['code_verifier']).toBeUndefined();
  });

  it('sends the resource (RFC 8707) on exchange and refresh when the config names one', async () => {
    const { client, transport } = build();

    await client.exchangeCode(
      confidential({ resource: 'https://mcp.vendor.example.com/mcp' }),
      EXCHANGE,
    );
    await client.refresh(confidential({ resource: 'https://mcp.vendor.example.com/mcp' }), REFRESH);

    expect(formOf(transport)['resource']).toBe('https://mcp.vendor.example.com/mcp');
    expect(new URLSearchParams(transport.sent[1]?.body).get('resource')).toBe(
      'https://mcp.vendor.example.com/mcp',
    );
  });

  it('carries the secret in no error, even when the provider echoes it back', async () => {
    const reply = {
      ...okReply(`{"error":"invalid_client","error_description":"bad secret ${SECRET}"}`),
      status: 401,
    };
    const { client } = build([reply]);

    const failure = await client.exchangeCode(confidential(), EXCHANGE).then(
      () => {
        throw new Error('expected a failure');
      },
      (error: unknown) => error as OAuthTokenError,
    );

    expect(`${failure.message} ${failure.detail} ${failure.stack ?? ''}`).not.toContain(SECRET);
    expect(failure.detail).toContain('invalid_client');
  });

  it('logs nothing, so the secret cannot reach a log', async () => {
    const spies = (['log', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(Logger.prototype, level),
    );
    const { client } = build();

    await client.exchangeCode(confidential(), EXCHANGE);
    await client.refresh(confidential(), REFRESH);

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  describe('revoke', () => {
    it('posts the token with its hint and the same client authentication', async () => {
      const { client, transport } = build([okReply('')]);

      const done = await client.revoke(
        confidential({ revocationUrl: 'https://login.vendor.example.com/revoke' }),
        REFRESH,
        'refresh_token',
      );

      expect(done).toBe(true);
      expect(transport.sent[0]?.path).toBe('/revoke');
      expect(formOf(transport)).toMatchObject({
        token: REFRESH,
        token_type_hint: 'refresh_token',
        client_secret: SECRET,
      });
    });

    it('does nothing when the provider publishes no revocation address', async () => {
      const { client, transport } = build();

      expect(await client.revoke(confidential(), REFRESH, 'refresh_token')).toBe(false);
      expect(transport.sent).toHaveLength(0);
    });

    it('never throws: an unreachable provider is just false', async () => {
      const { client } = build([{ ...okReply(''), status: 500 }]);

      await expect(
        client.revoke(
          confidential({ revocationUrl: 'https://login.vendor.example.com/revoke' }),
          REFRESH,
          'refresh_token',
        ),
      ).resolves.toBe(false);
    });

    it('is refused by the egress guard for an address that points inside', async () => {
      const { client, transport } = build();

      const done = await client.revoke(
        confidential({ revocationUrl: 'https://10.0.0.1/revoke' }),
        REFRESH,
        'refresh_token',
      );

      expect(done).toBe(false);
      expect(transport.sent).toHaveLength(0);
    });
  });
});

describe('buildAuthorizeUrl', () => {
  const parts = { redirectUri: 'https://claw.local/cb', state: 'st', challenge: 'ch' };

  it('adds the admin parameters (Google offline access) and joins scopes with the app separator', () => {
    const url = new URL(
      buildAuthorizeUrl(
        {
          ...CONFIG,
          extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
          scopeSeparator: ',',
        },
        parts,
      ),
    );

    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('scope')).toBe('read,write');
  });

  it('never lets an extra parameter replace one the sign-in sets', () => {
    const url = new URL(
      buildAuthorizeUrl(
        {
          ...CONFIG,
          extraAuthorizeParams: {
            state: 'evil',
            client_id: 'evil',
            redirect_uri: 'https://evil.example.com',
          },
        },
        parts,
      ),
    );

    expect(url.searchParams.get('state')).toBe('st');
    expect(url.searchParams.get('client_id')).toBe('client-abc');
    expect(url.searchParams.get('redirect_uri')).toBe('https://claw.local/cb');
  });

  it('drops the PKCE challenge only when the provider rejects it, and adds the resource when named', () => {
    const plain = new URL(
      buildAuthorizeUrl(
        { ...CONFIG, usePkce: false, resource: 'https://mcp.vendor.example.com/mcp' },
        parts,
      ),
    );
    const normal = new URL(buildAuthorizeUrl(CONFIG, parts));

    expect(plain.searchParams.has('code_challenge')).toBe(false);
    expect(plain.searchParams.get('resource')).toBe('https://mcp.vendor.example.com/mcp');
    expect(normal.searchParams.get('code_challenge_method')).toBe('S256');
    expect(normal.searchParams.has('resource')).toBe(false);
  });
});
