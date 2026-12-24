import { PUBLIC_ADDRESS, ScriptedResolver } from '../../egress/__tests__/egress-test-doubles';
import { SafeEgressManager } from '../../egress/managers/safe-egress.manager';
import { EgressTransport } from '../../egress/transports/egress.transport';
import { type EgressSendInput, type EgressSendResult } from '../../egress/types/egress.types';
import { type DiscoveryWrite, type StoredDiscovery } from '../types/oauth-discovery.types';

export const SERVER = 'https://mcp.vendor.example.com/mcp';
export const ISSUER = 'https://auth.vendor.example.com';
export const PRM_URL = 'https://mcp.vendor.example.com/.well-known/oauth-protected-resource/mcp';
export const AS_URL = `${ISSUER}/.well-known/oauth-authorization-server`;
export const REGISTER_URL = `${ISSUER}/register`;
export const DCR_SECRET = 'fixture-registered-secret-NOT-REAL-3';

export const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): EgressSendResult => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
  truncated: false,
});

export const notFound = (): EgressSendResult => ({
  status: 404,
  headers: {},
  body: '',
  truncated: false,
});

export const resourceDoc = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  resource: SERVER,
  authorization_servers: [ISSUER],
  scopes_supported: ['read'],
  ...extra,
});

export const issuerDoc = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/authorize`,
  token_endpoint: `${ISSUER}/token`,
  registration_endpoint: REGISTER_URL,
  revocation_endpoint: `${ISSUER}/revoke`,
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
  ...extra,
});

/** A web in a table: "METHOD https://host/path" to a reply. A request the table does not know is a 404. */
export class WebTransport extends EgressTransport {
  readonly seen: string[] = [];
  readonly bodies: string[] = [];

  constructor(private readonly web: Map<string, EgressSendResult | (() => EgressSendResult)>) {
    super();
  }

  send(input: EgressSendInput): Promise<EgressSendResult> {
    const key = `${input.method} https://${input.host}${input.path}`;
    this.seen.push(key);
    this.bodies.push(input.body ?? '');
    const reply = this.web.get(key);
    if (reply === undefined) return Promise.resolve(notFound());
    return Promise.resolve(typeof reply === 'function' ? reply() : reply);
  }

  count(prefix: string): number {
    return this.seen.filter((entry) => entry.startsWith(prefix)).length;
  }
}

export function happyWeb(): Map<string, EgressSendResult | (() => EgressSendResult)> {
  return new Map<string, EgressSendResult | (() => EgressSendResult)>([
    [
      `GET ${SERVER}`,
      json({ error: 'unauthorized' }, 401, {
        'www-authenticate': `Bearer resource_metadata="${PRM_URL}"`,
      }),
    ],
    [`GET ${PRM_URL}`, json(resourceDoc())],
    [`GET ${AS_URL}`, json(issuerDoc())],
    [`POST ${REGISTER_URL}`, json({ client_id: 'dcr-client-1' }, 201)],
  ]);
}

export function buildWeb(
  web = happyWeb(),
  resolve: (host: string) => string[] = () => [PUBLIC_ADDRESS],
): { transport: WebTransport; egress: SafeEgressManager } {
  const transport = new WebTransport(web);
  const egress = new SafeEgressManager(new ScriptedResolver((host) => resolve(host)), transport);
  return { transport, egress };
}

/** The discovery table in memory. */
export class MemoryDiscovery {
  readonly rows = new Map<string, StoredDiscovery & { keyVersion: number }>();

  find(key: string): Promise<StoredDiscovery | null> {
    const row = this.rows.get(key);
    return Promise.resolve(
      row === undefined ? null : { sealed: row.sealed, expiresAt: row.expiresAt },
    );
  }

  insertIfAbsent(key: string, value: DiscoveryWrite): Promise<void> {
    if (!this.rows.has(key)) this.rows.set(key, value);
    return Promise.resolve();
  }

  /** Compare-and-swap: writes only while the stored blob is still the one the caller read. */
  replaceIfUnchanged(key: string, expectedSealed: string, value: DiscoveryWrite): Promise<boolean> {
    if (this.rows.get(key)?.sealed !== expectedSealed) return Promise.resolve(false);
    this.rows.set(key, value);
    return Promise.resolve(true);
  }

  delete(key: string): Promise<void> {
    this.rows.delete(key);
    return Promise.resolve();
  }

  expireAll(): void {
    for (const row of this.rows.values()) row.expiresAt = new Date(Date.now() - 1000);
  }
}
