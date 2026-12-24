import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';

import { OAuthDiscoveryFailure } from '../../../common/enums/oauth-discovery-failure.enum';
import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { EGRESS_ALLOWED_PORTS } from '../../egress/constants/egress.constants';
import { assertPublicUrl } from '../../egress/utilities/assert-public-url.utility';
import { HostRulePolicyManager } from '../../host-rules/managers/host-rule-policy.manager';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { OAUTH_APP_SEAL_USER } from '../../oauth-apps/constants/oauth-apps.constants';
import { RuntimeSettingsManager } from '../../runtime-settings/managers/runtime-settings.manager';
import { OAuthDiscoveryClient } from '../clients/oauth-discovery.client';
import {
  OAUTH_DISCOVERY_CLIENT_NAME,
  OAUTH_DISCOVERY_SEAL_PREFIX,
  OAUTH_ISSUER_SCOPES_FALLBACK_MAX,
  OAUTH_MS_PER_HOUR,
  OAUTH_MS_PER_SECOND,
  OAUTH_PKCE_METHOD,
} from '../constants/oauth-discovery.constants';
import { OAuthDiscoveryError } from '../errors/oauth-discovery.error';
import { OAuthDiscoveryRepository } from '../repositories/oauth-discovery.repository';
import {
  authorizationServerSchema,
  protectedResourceSchema,
  registrationResponseSchema,
  storedDiscoverySchema,
} from '../schemas/oauth-metadata.schema';
import { type OAuthClientConfig } from '../types/oauth.types';
import {
  type DiscoveredClient,
  type DiscoveredOAuth,
  type IssuerMetadata,
  type ResourceMetadataResult,
} from '../types/oauth-discovery.types';
import {
  canonicalAddress,
  issuerMetadataCandidates,
  resourceCoversServer,
  resourceMetadataCandidates,
  resourceMetadataFromChallenge,
  sameOrigin,
} from '../utilities/oauth-discovery-urls.utility';
import { oauthRedirectUri } from '../utilities/oauth-redirect-uri.utility';

/**
 * MCP authorization discovery (the current MCP specification): the server's protected-resource metadata,
 * the authorization server's metadata, and dynamic client registration when the server offers it. Every
 * request is bounded and goes through SafeEgressManager. The issuer must be the address its metadata was
 * read from, and every endpoint must be a public https address on the issuer's own origin. What was
 * learned, including the registered client, is sealed and kept per server address so every user of that
 * server shares one registration.
 */
@Injectable()
export class OAuthDiscoveryManager {
  private readonly logger = new Logger(OAuthDiscoveryManager.name);
  private readonly inFlight = new Map<string, Promise<DiscoveredOAuth | null>>();

  constructor(
    private readonly client: OAuthDiscoveryClient,
    private readonly repository: OAuthDiscoveryRepository,
    private readonly crypto: CredentialCryptoManager,
    private readonly settings: RuntimeSettingsManager,
    private readonly hostRules: HostRulePolicyManager,
  ) {}

  /** The sign-in settings for a server address, or null when it cannot be signed in to without an app. */
  async configFor(
    serverUrl: string,
    scopes: readonly string[] = [],
  ): Promise<OAuthClientConfig | null> {
    const found = await this.discover(serverUrl, true);
    const client = found?.client ?? null;
    if (found === null || client === null) return null;
    return {
      ...this.endpoints(found, scopes),
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      tokenAuthMethod: client.tokenAuthMethod,
    };
  }

  /**
   * Only the addresses a server publishes, with no client registered: for a platform whose admin app
   * supplies the client but whose sign-in addresses are the server's own.
   */
  async endpointsFor(
    serverUrl: string,
    scopes: readonly string[] = [],
  ): Promise<Omit<OAuthClientConfig, 'clientId'> | null> {
    const found = await this.discover(serverUrl, false);
    return found === null ? null : this.endpoints(found, scopes);
  }

  private endpoints(
    found: DiscoveredOAuth,
    scopes: readonly string[],
  ): Omit<OAuthClientConfig, 'clientId'> {
    return {
      authorizeUrl: found.authorizeUrl,
      tokenUrl: found.tokenUrl,
      scopes: scopes.length > 0 ? [...scopes] : found.scopes,
      resource: found.resource,
      issuer: found.issuer,
      revocationUrl: found.revocationUrl,
    };
  }

  /** True when a user could sign in here with no admin app. Reads the published addresses; registers nothing. */
  async canSelfRegister(serverUrl: string): Promise<boolean> {
    const found = await this.discover(serverUrl, false);
    return found !== null && (found.client !== null || found.registrationUrl !== null);
  }

  /** Forgets what is known about a server, e.g. after its authorization server refused our client id. */
  async forget(serverUrl: string): Promise<void> {
    const key = this.keyOf(serverUrl);
    if (key !== null) await this.repository.delete(key);
  }

  /** Cached when fresh; otherwise discovered once per process at a time and stored sealed. */
  async discover(serverUrl: string, wantClient: boolean): Promise<DiscoveredOAuth | null> {
    const key = this.keyOf(serverUrl);
    if (key === null) return null;
    const flight = `${key}:${String(wantClient)}`;
    const running = this.inFlight.get(flight);
    if (running !== undefined) return running;
    const work = this.load(key, serverUrl, wantClient).finally(() => this.inFlight.delete(flight));
    this.inFlight.set(flight, work);
    return work;
  }

  private async load(
    key: string,
    serverUrl: string,
    wantClient: boolean,
  ): Promise<DiscoveredOAuth | null> {
    const stored = await this.repository.find(key);
    const previous = stored === null ? null : this.open(key, stored.sealed);
    const redirectUri = oauthRedirectUri();
    const stillGood = stored !== null && stored.expiresAt.getTime() > Date.now();
    if (previous !== null && stillGood && this.usable(previous, redirectUri, wantClient)) {
      return previous;
    }
    try {
      const fresh = await this.fetchAll(serverUrl, previous, redirectUri, wantClient);
      await this.store(key, fresh, stored?.sealed ?? null);
      // Read back so a concurrent discovery that stored first decides which client id everyone uses.
      const winner = await this.repository.find(key);
      return (winner === null ? null : this.open(key, winner.sealed)) ?? fresh;
    } catch (error) {
      this.logger.warn(
        `discover: ${error instanceof OAuthDiscoveryError ? error.failure : 'failed'}`,
      );
      return null;
    }
  }

  private async fetchAll(
    serverUrl: string,
    previous: DiscoveredOAuth | null,
    redirectUri: string,
    wantClient: boolean,
  ): Promise<DiscoveredOAuth> {
    const { timeoutMs } = await this.settings.loadOAuthDiscovery();
    const server = this.publicUrl(serverUrl);
    const resource = await this.readResource(server, timeoutMs);
    const issuerUrl = this.publicUrl(resource.issuer);
    const metadata = await this.readIssuer(issuerUrl, timeoutMs);
    await this.assertNotDenied(metadata);
    const base = {
      resource: canonicalAddress(serverUrl) ?? serverUrl,
      issuer: metadata.issuer,
      authorizeUrl: metadata.authorizeUrl,
      tokenUrl: metadata.tokenUrl,
      registrationUrl: metadata.registrationUrl,
      revocationUrl: metadata.revocationUrl,
      methodsSupported: metadata.methodsSupported,
      scopes: this.scopesToAsk(resource.scopes, metadata.scopes),
      redirectUri,
    };
    const kept = this.keepable(previous, base.issuer, redirectUri);
    if (kept !== null) return { ...base, client: kept };
    if (!wantClient || base.registrationUrl === null) return { ...base, client: null };
    return { ...base, client: await this.registerClient(base, timeoutMs) };
  }

  /** The server's own list when it has one; else the issuer's, unless that is its whole catalogue. */
  private scopesToAsk(resource: string[], issuer: string[]): string[] {
    if (resource.length > 0) return resource;
    return issuer.length > OAUTH_ISSUER_SCOPES_FALLBACK_MAX ? [] : issuer;
  }

  /** The protected resource's metadata: from the 401 challenge, then the well-known addresses, then the server itself. */
  private async readResource(server: URL, timeoutMs: number): Promise<ResourceMetadataResult> {
    const candidates = await this.resourceCandidates(server, timeoutMs);
    for (const candidate of candidates) {
      const answer = await this.client.get(candidate, timeoutMs);
      if (answer.status !== 200) continue;
      const parsed = protectedResourceSchema.safeParse(answer.json);
      if (!parsed.success) throw new OAuthDiscoveryError(OAuthDiscoveryFailure.BAD_METADATA);
      if (!resourceCoversServer(parsed.data.resource, server.href)) {
        throw new OAuthDiscoveryError(OAuthDiscoveryFailure.RESOURCE_MISMATCH);
      }
      const issuer = parsed.data.authorization_servers?.find((entry) => this.isPublic(entry));
      if (issuer === undefined) throw new OAuthDiscoveryError(OAuthDiscoveryFailure.BAD_METADATA);
      return { issuer, scopes: parsed.data.scopes_supported ?? [] };
    }
    // An older server has no resource metadata and is its own authorization server.
    return { issuer: server.origin, scopes: [] };
  }

  private async resourceCandidates(server: URL, timeoutMs: number): Promise<string[]> {
    const probe = await this.client.get(server.href, timeoutMs);
    const advertised = resourceMetadataFromChallenge(probe.status === 401 ? probe.challenge : null);
    // A challenge may only point at the server's own origin, so it cannot send us anywhere else.
    const own = advertised !== null && sameOrigin(advertised, server.href) ? [advertised] : [];
    return [...own, ...resourceMetadataCandidates(server).filter((entry) => !own.includes(entry))];
  }

  private async readIssuer(issuer: URL, timeoutMs: number): Promise<IssuerMetadata> {
    for (const candidate of issuerMetadataCandidates(issuer)) {
      const answer = await this.client.get(candidate, timeoutMs);
      if (answer.status !== 200) continue;
      const parsed = authorizationServerSchema.safeParse(answer.json);
      if (!parsed.success) throw new OAuthDiscoveryError(OAuthDiscoveryFailure.BAD_METADATA);
      return this.vetIssuer(issuer, parsed.data);
    }
    throw new OAuthDiscoveryError(OAuthDiscoveryFailure.NO_METADATA);
  }

  private vetIssuer(
    issuer: URL,
    data: ReturnType<typeof authorizationServerSchema.parse>,
  ): IssuerMetadata {
    if (canonicalAddress(data.issuer) !== canonicalAddress(issuer.href)) {
      throw new OAuthDiscoveryError(OAuthDiscoveryFailure.ISSUER_MISMATCH);
    }
    if (data.code_challenge_methods_supported?.includes(OAUTH_PKCE_METHOD) !== true) {
      throw new OAuthDiscoveryError(OAuthDiscoveryFailure.NO_PKCE);
    }
    const own = (value: string): string => {
      if (!this.isPublic(value) || !sameOrigin(value, issuer.href)) {
        throw new OAuthDiscoveryError(OAuthDiscoveryFailure.ENDPOINT_NOT_ALLOWED);
      }
      return new URL(value).href;
    };
    return {
      issuer: data.issuer,
      authorizeUrl: own(data.authorization_endpoint),
      tokenUrl: own(data.token_endpoint),
      registrationUrl:
        data.registration_endpoint === undefined ? null : own(data.registration_endpoint),
      revocationUrl: data.revocation_endpoint === undefined ? null : own(data.revocation_endpoint),
      // RFC 8414: when the field is absent the default is client_secret_basic.
      methodsSupported: data.token_endpoint_auth_methods_supported ?? ['client_secret_basic'],
      scopes: data.scopes_supported ?? [],
    };
  }

  /**
   * An admin DENY rule for a host stops sign-in with it, however the host was found. Allow-lists are
   * not applied: they describe the servers users may add, and a server's own sign-in host is not one of them.
   */
  private async assertNotDenied(metadata: IssuerMetadata): Promise<void> {
    const urls = [
      metadata.issuer,
      metadata.authorizeUrl,
      metadata.tokenUrl,
      metadata.registrationUrl,
    ];
    for (const url of urls) {
      if (url === null) continue;
      const verdict = await this.hostRules.evaluate({ host: new URL(url).hostname });
      if (!verdict.allowed && verdict.reason === 'DENIED_BY_RULE') {
        throw new OAuthDiscoveryError(OAuthDiscoveryFailure.ENDPOINT_NOT_ALLOWED);
      }
    }
  }

  /** RFC 7591. A public client when the server allows one; otherwise the strongest secret method it lists. */
  private async registerClient(
    base: Omit<DiscoveredOAuth, 'client'>,
    timeoutMs: number,
  ): Promise<DiscoveredClient> {
    const requested = this.requestedMethod(base.methodsSupported);
    const answer = await this.client.register(
      base.registrationUrl ?? '',
      {
        client_name: OAUTH_DISCOVERY_CLIENT_NAME,
        redirect_uris: [base.redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: requested.wire,
      },
      timeoutMs,
    );
    const parsed = registrationResponseSchema.safeParse(answer);
    if (!parsed.success) throw new OAuthDiscoveryError(OAuthDiscoveryFailure.REGISTRATION_FAILED);
    const registered = parsed.data;
    if (
      registered.redirect_uris !== undefined &&
      !registered.redirect_uris.includes(base.redirectUri)
    ) {
      throw new OAuthDiscoveryError(OAuthDiscoveryFailure.REGISTRATION_FAILED);
    }
    const method = this.methodFromWire(registered.token_endpoint_auth_method ?? requested.wire);
    const secret = registered.client_secret ?? null;
    if (method !== OAuthTokenAuthMethod.NONE && secret === null) {
      throw new OAuthDiscoveryError(OAuthDiscoveryFailure.REGISTRATION_FAILED);
    }
    const expires = registered.client_secret_expires_at ?? 0;
    return {
      clientId: registered.client_id,
      clientSecret: method === OAuthTokenAuthMethod.NONE ? null : secret,
      tokenAuthMethod: method,
      secretExpiresAt: expires === 0 ? null : expires * OAUTH_MS_PER_SECOND,
    };
  }

  private requestedMethod(supported: readonly string[]): { wire: string } {
    if (supported.includes('none')) return { wire: 'none' };
    if (supported.includes('client_secret_post')) return { wire: 'client_secret_post' };
    return { wire: 'client_secret_basic' };
  }

  private methodFromWire(wire: string): OAuthTokenAuthMethod {
    if (wire === 'none') return OAuthTokenAuthMethod.NONE;
    if (wire === 'client_secret_post') return OAuthTokenAuthMethod.CLIENT_SECRET_POST;
    if (wire === 'client_secret_basic') return OAuthTokenAuthMethod.CLIENT_SECRET_BASIC;
    throw new OAuthDiscoveryError(OAuthDiscoveryFailure.REGISTRATION_FAILED);
  }

  /** A stored record serves a caller when its client is still good, or the caller wants none or none can be had. */
  private usable(found: DiscoveredOAuth, redirectUri: string, wantClient: boolean): boolean {
    const holdsOn = found.redirectUri === redirectUri && !this.secretLapsed(found.client);
    return holdsOn && (!wantClient || found.client !== null || found.registrationUrl === null);
  }

  /** A client already registered stays valid across a metadata refresh while issuer, redirect and secret still hold. */
  private keepable(
    previous: DiscoveredOAuth | null,
    issuer: string,
    redirectUri: string,
  ): DiscoveredClient | null {
    const client = previous?.client ?? null;
    if (previous === null || client === null) return null;
    const sameServer = previous.issuer === issuer && previous.redirectUri === redirectUri;
    return sameServer && !this.secretLapsed(client) ? client : null;
  }

  private secretLapsed(client: DiscoveredClient | null): boolean {
    return (
      client !== null && client.secretExpiresAt !== null && client.secretExpiresAt <= Date.now()
    );
  }

  /**
   * `readSealed` is the blob this refresh started from (null when there was none). A row another process changed
   * since is left alone: whoever wrote first stands, and every caller reads that one back.
   */
  private async store(
    key: string,
    value: DiscoveredOAuth,
    readSealed: string | null,
  ): Promise<void> {
    const { cacheHours } = await this.settings.loadOAuthDiscovery();
    const sealed = this.crypto.seal(JSON.stringify(value), OAUTH_APP_SEAL_USER, this.aad(key));
    const now = new Date();
    const ttl = now.getTime() + cacheHours * OAUTH_MS_PER_HOUR;
    const secretEnds = value.client?.secretExpiresAt ?? Number.POSITIVE_INFINITY;
    const write = {
      sealed: sealed.ciphertext,
      keyVersion: sealed.keyVersion,
      expiresAt: new Date(Math.min(ttl, secretEnds)),
    };
    if (readSealed === null) await this.repository.insertIfAbsent(key, write, now);
    else await this.repository.replaceIfUnchanged(key, readSealed, write, now);
  }

  private open(key: string, sealed: string): DiscoveredOAuth | null {
    const plain = this.crypto.open(sealed, OAUTH_APP_SEAL_USER, this.aad(key));
    if (plain === null) return null;
    try {
      const parsed = storedDiscoverySchema.safeParse(JSON.parse(plain));
      return parsed.success ? (parsed.data as DiscoveredOAuth) : null;
    } catch {
      return null;
    }
  }

  private aad(key: string): string {
    return `${OAUTH_DISCOVERY_SEAL_PREFIX}${key}`;
  }

  private keyOf(serverUrl: string): string | null {
    const canonical = canonicalAddress(serverUrl);
    return canonical === null ? null : createHash('sha256').update(canonical).digest('hex');
  }

  private publicUrl(raw: string): URL {
    try {
      return assertPublicUrl(raw, { allowedPorts: EGRESS_ALLOWED_PORTS }).url;
    } catch {
      throw new OAuthDiscoveryError(OAuthDiscoveryFailure.ENDPOINT_NOT_ALLOWED);
    }
  }

  private isPublic(raw: string): boolean {
    try {
      assertPublicUrl(raw, { allowedPorts: EGRESS_ALLOWED_PORTS });
      return true;
    } catch {
      return false;
    }
  }
}
