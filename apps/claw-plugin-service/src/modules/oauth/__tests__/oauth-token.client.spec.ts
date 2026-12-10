import { Logger } from '@nestjs/common';

import { OAuthTokenFailureKind } from '../../../common/enums/oauth-token-failure-kind.enum';
import {
  buildEgress,
  okReply,
  RecordingTransport,
  redirectReply,
  ScriptedResolver,
} from '../../egress/__tests__/egress-test-doubles';
import { OAuthTokenClient } from '../clients/oauth-token.client';
import { type OAuthTokenError } from '../errors/oauth-token.error';
import { ACCESS, CONFIG, REFRESH } from './oauth-fixtures';

const TOKEN_BODY = JSON.stringify({
  access_token: ACCESS,
  token_type: 'Bearer',
  refresh_token: REFRESH,
  expires_in: 3600,
});
const EXCHANGE = {
  code: 'code-SENTINEL',
  verifier: 'verifier-SENTINEL',
  redirectUri: 'https://claw.local/api/v1/plugins/oauth/callback',
};

function build(transport: RecordingTransport = new RecordingTransport([okReply(TOKEN_BODY)])) {
  const { egress } = buildEgress(undefined, transport);
  return { client: new OAuthTokenClient(egress), transport };
}

const failureOf = (work: Promise<unknown>): Promise<OAuthTokenError> =>
  work.then(
    () => {
      throw new Error('expected a failure');
    },
    (error: unknown) => error as OAuthTokenError,
  );

describe('OAuthTokenClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts the code and the PKCE verifier as a form to the token URL', async () => {
    const { client, transport } = build();

    const tokens = await client.exchangeCode(CONFIG, EXCHANGE);

    expect(tokens).toEqual({ accessToken: ACCESS, refreshToken: REFRESH, expiresInSeconds: 3600 });
    const sent = transport.sent[0];
    expect(sent?.host).toBe('login.vendor.example.com');
    expect(sent?.path).toBe('/token');
    expect(sent?.method).toBe('POST');
    expect(sent?.headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(new URLSearchParams(sent?.body))).toEqual({
      grant_type: 'authorization_code',
      code: 'code-SENTINEL',
      code_verifier: 'verifier-SENTINEL',
      redirect_uri: EXCHANGE.redirectUri,
      client_id: 'client-abc',
    });
  });

  it('refreshes with the refresh token and the client id', async () => {
    const { client, transport } = build();

    await client.refresh(CONFIG, REFRESH);

    expect(Object.fromEntries(new URLSearchParams(transport.sent[0]?.body))).toEqual({
      grant_type: 'refresh_token',
      refresh_token: REFRESH,
      client_id: 'client-abc',
    });
  });

  it('accepts an answer without refresh token or expiry', async () => {
    const { client } = build(new RecordingTransport([okReply('{"access_token":"abc"}')]));

    await expect(client.exchangeCode(CONFIG, EXCHANGE)).resolves.toEqual({
      accessToken: 'abc',
      refreshToken: null,
      expiresInSeconds: null,
    });
  });

  it.each([
    ['not JSON', 'access_token=abc'],
    ['no access token', '{"token_type":"bearer"}'],
    ['a token type we cannot send', '{"access_token":"abc","token_type":"mac"}'],
    ['a token that would break the header', '{"access_token":"abc\\r\\nX-Evil: 1"}'],
    ['an oversized token', JSON.stringify({ access_token: 'a'.repeat(9000) })],
  ])('refuses %s', async (_label, body) => {
    const { client } = build(new RecordingTransport([okReply(body)]));

    const failure = await failureOf(client.exchangeCode(CONFIG, EXCHANGE));

    expect(failure.kind).toBe(OAuthTokenFailureKind.UNAVAILABLE);
  });

  it('reads invalid_grant as REJECTED, so a dead refresh token is not retried', async () => {
    const reply = { ...okReply('{"error":"invalid_grant"}'), status: 400 };
    const { client } = build(new RecordingTransport([reply]));

    const failure = await failureOf(client.refresh(CONFIG, REFRESH));

    expect(failure.kind).toBe(OAuthTokenFailureKind.REJECTED);
  });

  it.each([401, 429, 500, 503])(
    'reads status %s without invalid_grant as UNAVAILABLE',
    async (status) => {
      const { client } = build(new RecordingTransport([{ ...okReply('nope'), status }]));

      const failure = await failureOf(client.refresh(CONFIG, REFRESH));

      expect(failure.kind).toBe(OAuthTokenFailureKind.UNAVAILABLE);
    },
  );

  it('never follows a redirect (the code and verifier would go with it)', async () => {
    const transport = new RecordingTransport([redirectReply('https://evil.example.com/', 307)]);
    const { client } = build(transport);

    await failureOf(client.exchangeCode(CONFIG, EXCHANGE));

    expect(transport.sent).toHaveLength(1);
  });

  it.each(['127.0.0.1', '10.0.0.5', '169.254.169.254'])(
    'sends nothing when the token host resolves to %s',
    async (address) => {
      const transport = new RecordingTransport();
      const { egress } = buildEgress(new ScriptedResolver(() => [address]), transport);

      const failure = await failureOf(new OAuthTokenClient(egress).exchangeCode(CONFIG, EXCHANGE));

      expect(failure.kind).toBe(OAuthTokenFailureKind.UNAVAILABLE);
      expect(transport.sent).toHaveLength(0);
    },
  );

  it('carries no code, verifier, token or response body in the error it throws', async () => {
    const reply = {
      ...okReply(`{"error":"invalid_grant","error_description":"${REFRESH}"}`),
      status: 400,
    };
    const { client } = build(new RecordingTransport([reply]));

    const failure = await failureOf(client.refresh(CONFIG, REFRESH));

    expect(`${failure.message} ${failure.detail}`).not.toContain('SENTINEL');
  });

  it('logs nothing at all', async () => {
    const spies = (['log', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(Logger.prototype, level),
    );
    const { client } = build();

    await client.exchangeCode(CONFIG, EXCHANGE);

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
