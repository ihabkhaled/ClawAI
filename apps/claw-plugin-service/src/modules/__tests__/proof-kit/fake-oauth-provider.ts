import { createHash } from 'node:crypto';

import { type EgressSendResult } from '../../egress/types/egress.types';
import { emptyReply, type FakeHandler, type FakeRequest, jsonReply } from './fake-network';

export type FakeTokenAuthMethod = 'client_secret_post' | 'client_secret_basic' | 'none';

export type FakeOAuthOptions = {
  /** The host the provider is mounted on. Must look public: the egress guard checks it. */
  host?: string;
  /** What the provider accepts at the token endpoint for the clients it makes. */
  tokenAuthMethod?: FakeTokenAuthMethod;
  issueRefreshToken?: boolean;
  rotateRefreshToken?: boolean;
  accessTtlSeconds?: number;
  supportsRegistration?: boolean;
  supportsRevocation?: boolean;
  /** Metadata `issuer`: set it to another host to test the mismatched-issuer refusal. */
  metadataIssuer?: string;
  /** Metadata `token_endpoint`: set it to a private address to test that discovery cannot reach it. */
  metadataTokenEndpoint?: string;
  /** Echo `iss` on the authorization response (RFC 9207). */
  echoIssuer?: boolean;
};

export type FakeClient = {
  clientId: string;
  clientSecret: string | null;
  redirectUris: string[];
  authMethod: FakeTokenAuthMethod;
};

/** One line per request the provider answered. It never holds a code, a token, a verifier or a secret. */
export type FakeOAuthCall = {
  path: string;
  grantType: string | null;
  clientId: string | null;
  usedSecret: boolean;
  usedBasicAuth: boolean;
  usedPkce: boolean;
  outcome: string;
};

type CodeRecord = {
  clientId: string;
  redirectUri: string;
  challenge: string | null;
  scope: string;
  resource: string | null;
  grantId: string;
  used: boolean;
};

type GrantRecord = {
  clientId: string;
  /** Which person at the provider said yes. */
  account: string;
  active: boolean;
  currentRefresh: string | null;
  spentRefresh: Set<string>;
  accessTokens: Set<string>;
};

type AccessRecord = { grantId: string; expiresAtMs: number; revoked: boolean };

const sha256Base64Url = (value: string): string =>
  createHash('sha256').update(value).digest('base64url');

function padded(prefix: string, counter: number): string {
  return `${prefix}-${String(counter).padStart(4, '0')}`;
}

/**
 * A fake OAuth 2 authorization server, test code only. It behaves like the strict end of the real
 * world so a flaw in our client shows up here: PKCE S256 is checked, a code works once (and a replay
 * kills the grant), refresh tokens rotate (and a replayed old one kills the grant), a confidential
 * client must authenticate the way it registered, a revoked or denied grant says no.
 */
export class FakeOAuthProvider {
  readonly host: string;
  readonly calls: FakeOAuthCall[] = [];
  readonly clients = new Map<string, FakeClient>();
  private readonly codes = new Map<string, CodeRecord>();
  private readonly grants = new Map<string, GrantRecord>();
  private readonly accessTokens = new Map<string, AccessRecord>();
  private readonly refreshIndex = new Map<string, string>();
  private counter = 0;

  constructor(private readonly options: FakeOAuthOptions = {}) {
    this.host = options.host ?? 'login.fake-vendor.example.com';
  }

  get issuer(): string {
    return `https://${this.host}`;
  }

  readonly handler: FakeHandler = (request) => {
    if (request.method === 'GET' && request.path.startsWith('/.well-known/')) {
      return this.metadata();
    }
    if (request.method === 'POST' && request.path === '/register') return this.register(request);
    if (request.method === 'POST' && request.path === '/token') return this.token(request);
    if (request.method === 'POST' && request.path === '/revoke') return this.revoke(request);
    return emptyReply(404);
  };

  /** A client an admin set up by hand: the id and secret the admin would type into the app form. */
  provisionClient(
    input: {
      redirectUris?: string[];
      authMethod?: FakeTokenAuthMethod;
      confidential?: boolean;
    } = {},
  ): FakeClient {
    const authMethod = input.authMethod ?? this.options.tokenAuthMethod ?? 'client_secret_post';
    const confidential = input.confidential ?? authMethod !== 'none';
    const client: FakeClient = {
      clientId: padded('fake-client', this.next()),
      clientSecret: confidential ? padded('fake-secret', this.next()) : null,
      redirectUris: input.redirectUris ?? [],
      authMethod: confidential ? authMethod : 'none',
    };
    this.clients.set(client.clientId, client);
    return client;
  }

  /**
   * The browser half. `authorizeUrl` is the address our service handed to the user; the answer is the
   * address the browser is sent back to (our callback), with a code, or with an error when the user
   * said no. It throws for what a real provider would show as an error page instead of redirecting.
   */
  authorize(
    authorizeUrl: string,
    decision: 'approve' | 'deny' = 'approve',
    account = 'account-a',
  ): { redirectTo: string; code: string | null } {
    const url = new URL(authorizeUrl);
    if (url.host !== this.host) throw new Error('authorize: not this provider');
    const query = url.searchParams;
    const client = this.clients.get(query.get('client_id') ?? '');
    if (client === undefined) throw new Error('authorize: unknown client');
    const redirectUri = query.get('redirect_uri') ?? '';
    if (!client.redirectUris.includes(redirectUri)) {
      throw new Error('authorize: redirect_uri is not registered');
    }
    const state = query.get('state') ?? '';
    const back = new URL(redirectUri);
    if (decision === 'deny') {
      back.searchParams.set('error', 'access_denied');
      back.searchParams.set('state', state);
      return { redirectTo: back.href, code: null };
    }
    const challenge = query.get('code_challenge');
    if (challenge !== null && query.get('code_challenge_method') !== 'S256') {
      throw new Error('authorize: only S256 is accepted');
    }
    const grantId = padded('fake-grant', this.next());
    this.grants.set(grantId, {
      clientId: client.clientId,
      account,
      active: true,
      currentRefresh: null,
      spentRefresh: new Set(),
      accessTokens: new Set(),
    });
    const code = padded('fake-code', this.next());
    this.codes.set(code, {
      clientId: client.clientId,
      redirectUri,
      challenge,
      scope: query.get('scope') ?? '',
      resource: query.get('resource'),
      grantId,
      used: false,
    });
    back.searchParams.set('code', code);
    back.searchParams.set('state', state);
    if (this.options.echoIssuer === true) back.searchParams.set('iss', this.issuer);
    return { redirectTo: back.href, code };
  }

  /** The check a fake MCP server makes on a bearer token. */
  isAccessTokenValid(token: string): boolean {
    const record = this.accessTokens.get(token);
    if (record === undefined || record.revoked) return false;
    if (Date.now() >= record.expiresAtMs) return false;
    return this.grants.get(record.grantId)?.active === true;
  }

  /** Which provider account a good access token belongs to, or null when the token is not good. */
  accountOf(token: string): string | null {
    if (!this.isAccessTokenValid(token)) return null;
    const record = this.accessTokens.get(token);
    return record === undefined ? null : (this.grants.get(record.grantId)?.account ?? null);
  }

  /** The user removed the app in the provider's own settings: every token of every grant stops working. */
  revokeEverything(): void {
    for (const grant of this.grants.values()) grant.active = false;
  }

  /** Only the refresh side dies: the short access token still runs until it expires. */
  killRefreshTokens(): void {
    for (const grant of this.grants.values()) grant.currentRefresh = null;
  }

  grantCount(): number {
    return [...this.grants.values()].filter((grant) => grant.active).length;
  }

  private metadata(): EgressSendResult {
    const base = this.issuer;
    return jsonReply(200, {
      issuer: this.options.metadataIssuer ?? base,
      authorization_endpoint: `${base}/authorize`,
      token_endpoint: this.options.metadataTokenEndpoint ?? `${base}/token`,
      ...(this.options.supportsRegistration === false
        ? {}
        : { registration_endpoint: `${base}/register` }),
      ...(this.options.supportsRevocation === false
        ? {}
        : { revocation_endpoint: `${base}/revoke` }),
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: [
        this.options.tokenAuthMethod ?? 'client_secret_post',
        'none',
      ],
    });
  }

  private register(request: FakeRequest): EgressSendResult {
    if (this.options.supportsRegistration === false) return emptyReply(404);
    let body: { redirect_uris?: unknown; token_endpoint_auth_method?: unknown };
    try {
      body = JSON.parse(request.body) as typeof body;
    } catch {
      return jsonReply(400, { error: 'invalid_client_metadata' });
    }
    const uris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter((uri): uri is string => typeof uri === 'string')
      : [];
    if (uris.length === 0 || uris.some((uri) => !uri.startsWith('https://'))) {
      return jsonReply(400, { error: 'invalid_redirect_uri' });
    }
    const wanted = body.token_endpoint_auth_method;
    const method: FakeTokenAuthMethod =
      wanted === 'none' ? 'none' : (this.options.tokenAuthMethod ?? 'client_secret_post');
    const client = this.provisionClient({ redirectUris: uris, authMethod: method });
    this.calls.push(this.line('/register', null, client.clientId, false, false, false, 'created'));
    return jsonReply(201, {
      client_id: client.clientId,
      ...(client.clientSecret === null ? {} : { client_secret: client.clientSecret }),
      redirect_uris: uris,
      token_endpoint_auth_method: client.authMethod,
    });
  }

  private token(request: FakeRequest): EgressSendResult {
    const form = new URLSearchParams(request.body);
    const grantType = form.get('grant_type');
    const auth = this.authenticate(request, form);
    const usedPkce = form.has('code_verifier');
    const log = (outcome: string): void => {
      this.calls.push(
        this.line(
          '/token',
          grantType,
          auth.clientId,
          auth.usedSecret,
          auth.usedBasic,
          usedPkce,
          outcome,
        ),
      );
    };
    if (auth.client === null) {
      log('invalid_client');
      return jsonReply(401, { error: 'invalid_client' });
    }
    const answer = this.grant(grantType, auth.client, form);
    log(answer.status === 200 ? 'issued' : 'refused');
    return answer;
  }

  private authenticate(
    request: FakeRequest,
    form: URLSearchParams,
  ): {
    client: FakeClient | null;
    clientId: string | null;
    usedSecret: boolean;
    usedBasic: boolean;
  } {
    const header = request.headers['authorization'] ?? '';
    const basic = header.startsWith('Basic ')
      ? Buffer.from(header.slice(6), 'base64').toString('utf8')
      : null;
    const split = basic === null ? -1 : basic.indexOf(':');
    const basicId = basic === null || split < 0 ? null : decodeURIComponent(basic.slice(0, split));
    const basicSecret =
      basic === null || split < 0 ? null : decodeURIComponent(basic.slice(split + 1));
    const clientId = basicId ?? form.get('client_id');
    const secret = basicSecret ?? form.get('client_secret');
    const client = clientId === null ? undefined : this.clients.get(clientId);
    const base = {
      clientId,
      usedSecret: secret !== null,
      usedBasic: basicId !== null,
    };
    if (client === undefined) return { client: null, ...base };
    if (client.authMethod === 'none') return { client, ...base };
    // A confidential client must use the method it registered with, and the right secret.
    const methodOk =
      client.authMethod === 'client_secret_basic' ? basicSecret !== null : basicSecret === null;
    return !methodOk || secret !== client.clientSecret
      ? { client: null, ...base }
      : { client, ...base };
  }

  private grant(
    grantType: string | null,
    client: FakeClient,
    form: URLSearchParams,
  ): EgressSendResult {
    if (grantType === 'authorization_code') return this.exchangeCode(client, form);
    if (grantType === 'refresh_token') return this.refreshGrant(client, form);
    return jsonReply(400, { error: 'unsupported_grant_type' });
  }

  private exchangeCode(client: FakeClient, form: URLSearchParams): EgressSendResult {
    const record = this.codes.get(form.get('code') ?? '');
    if (record === undefined || record.clientId !== client.clientId) {
      return jsonReply(400, { error: 'invalid_grant' });
    }
    const grant = this.grants.get(record.grantId);
    if (record.used) {
      // A replayed code is an attack signal: the grant it made is closed.
      if (grant !== undefined) grant.active = false;
      return jsonReply(400, { error: 'invalid_grant' });
    }
    record.used = true;
    if (form.get('redirect_uri') !== record.redirectUri) {
      return jsonReply(400, { error: 'invalid_grant' });
    }
    if (record.challenge !== null) {
      const verifier = form.get('code_verifier');
      if (verifier === null || sha256Base64Url(verifier) !== record.challenge) {
        return jsonReply(400, { error: 'invalid_grant' });
      }
    }
    return grant?.active === true
      ? this.issue(record.grantId, grant, record.scope)
      : jsonReply(400, { error: 'invalid_grant' });
  }

  private refreshGrant(client: FakeClient, form: URLSearchParams): EgressSendResult {
    const presented = form.get('refresh_token') ?? '';
    const grantId = this.refreshIndex.get(presented);
    const grant = grantId === undefined ? undefined : this.grants.get(grantId);
    if (grantId === undefined || grant === undefined || grant.clientId !== client.clientId) {
      return jsonReply(400, { error: 'invalid_grant' });
    }
    if (grant.spentRefresh.has(presented)) {
      // A rotated-out token coming back means it leaked: close the grant.
      grant.active = false;
      return jsonReply(400, { error: 'invalid_grant' });
    }
    if (!grant.active || grant.currentRefresh !== presented) {
      return jsonReply(400, { error: 'invalid_grant' });
    }
    if (this.options.rotateRefreshToken !== false) grant.spentRefresh.add(presented);
    return this.issue(grantId, grant, '');
  }

  private issue(grantId: string, grant: GrantRecord, scope: string): EgressSendResult {
    const ttl = this.options.accessTtlSeconds ?? 3600;
    const access = padded('fake-access', this.next());
    this.accessTokens.set(access, {
      grantId,
      expiresAtMs: Date.now() + ttl * 1000,
      revoked: false,
    });
    grant.accessTokens.add(access);
    let refresh: string | null = null;
    if (this.options.issueRefreshToken !== false) {
      const rotate = this.options.rotateRefreshToken !== false;
      refresh =
        rotate || grant.currentRefresh === null
          ? padded('fake-refresh', this.next())
          : grant.currentRefresh;
      grant.currentRefresh = refresh;
      this.refreshIndex.set(refresh, grantId);
    }
    return jsonReply(200, {
      access_token: access,
      token_type: 'Bearer',
      expires_in: ttl,
      ...(refresh === null ? {} : { refresh_token: refresh }),
      ...(scope === '' ? {} : { scope }),
    });
  }

  private revoke(request: FakeRequest): EgressSendResult {
    if (this.options.supportsRevocation === false) return emptyReply(404);
    const form = new URLSearchParams(request.body);
    const token = form.get('token') ?? '';
    const accessRecord = this.accessTokens.get(token);
    if (accessRecord !== undefined) accessRecord.revoked = true;
    const grantId = this.refreshIndex.get(token);
    const grant = grantId === undefined ? undefined : this.grants.get(grantId);
    if (grant !== undefined) {
      grant.active = false;
      for (const issued of grant.accessTokens) {
        const record = this.accessTokens.get(issued);
        if (record !== undefined) record.revoked = true;
      }
    }
    this.calls.push(this.line('/revoke', null, null, false, false, false, 'revoked'));
    // RFC 7009: the answer is 200 whether or not the token was known.
    return emptyReply(200);
  }

  private line(
    path: string,
    grantType: string | null,
    clientId: string | null,
    usedSecret: boolean,
    usedBasicAuth: boolean,
    usedPkce: boolean,
    outcome: string,
  ): FakeOAuthCall {
    return { path, grantType, clientId, usedSecret, usedBasicAuth, usedPkce, outcome };
  }

  private next(): number {
    this.counter += 1;
    return this.counter;
  }
}
