import { type EgressSendInput, type EgressSendResult } from '../../egress/types/egress.types';
import { EgressTransport } from '../../egress/transports/egress.transport';
import { SafeEgressManager } from '../../egress/managers/safe-egress.manager';
import { PUBLIC_ADDRESS, ScriptedResolver } from '../../egress/__tests__/egress-test-doubles';

/**
 * The proof kit's network: no socket is ever opened.
 *
 * Production code reaches a provider or an MCP server only through `SafeEgressManager`, which refuses
 * private addresses by design. This kit keeps that guard fully on: DNS answers come from the scripted
 * resolver below (public by default, private on request, so a test can prove the guard still refuses),
 * and the last hop, the pinned socket, is replaced by `FakeNetworkTransport`, which hands the request
 * to the fake server mounted on that host. There is no switch in production code and there never
 * will be one: the seam is the constructor argument the egress manager already has.
 *
 * Every value a fake issues looks like what it is (`fake-access-0001`), never like a real key.
 */

export type FakeRequest = {
  method: string;
  host: string;
  path: string;
  query: URLSearchParams;
  /** Lower-case header names. */
  headers: Record<string, string>;
  body: string;
};

export type FakeHandler = (request: FakeRequest) => EgressSendResult;

export function jsonReply(
  status: number,
  payload: unknown,
  headers: Record<string, string> = {},
): EgressSendResult {
  return {
    status,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(payload),
    truncated: false,
  };
}

export function emptyReply(status: number, headers: Record<string, string> = {}): EgressSendResult {
  return { status, headers, body: '', truncated: false };
}

/** Hands each request to the fake server mounted on its host; an unmounted host answers 404. */
export class FakeNetworkTransport extends EgressTransport {
  readonly requests: FakeRequest[] = [];
  private readonly mounts = new Map<string, FakeHandler>();

  mount(host: string, handler: FakeHandler): void {
    this.mounts.set(host.toLowerCase(), handler);
  }

  unmount(host: string): void {
    this.mounts.delete(host.toLowerCase());
  }

  send(input: EgressSendInput): Promise<EgressSendResult> {
    const url = new URL(`https://${input.host}${input.path}`);
    const request: FakeRequest = {
      method: input.method,
      host: input.host,
      path: url.pathname,
      query: url.searchParams,
      headers: Object.fromEntries(
        Object.entries(input.headers).map(([name, value]) => [name.toLowerCase(), value]),
      ),
      body: input.body ?? '',
    };
    this.requests.push(request);
    const handler = this.mounts.get(input.host.toLowerCase());
    return Promise.resolve(handler === undefined ? emptyReply(404) : handler(request));
  }

  /** How many requests reached this host, for "no call left the building" assertions. */
  countFor(host: string): number {
    return this.requests.filter((request) => request.host === host.toLowerCase()).length;
  }
}

export type FakeNetwork = {
  transport: FakeNetworkTransport;
  resolver: ScriptedResolver;
  egress: SafeEgressManager;
  /** Make DNS for `host` answer this address from now on (a private one proves the guard refuses). */
  resolveTo: (host: string, ...addresses: string[]) => void;
};

/** A fresh network: every name resolves to one public address until `resolveTo` says otherwise. */
export function buildFakeNetwork(): FakeNetwork {
  const overrides = new Map<string, string[]>();
  const resolver = new ScriptedResolver((host) => overrides.get(host) ?? [PUBLIC_ADDRESS]);
  const transport = new FakeNetworkTransport();
  return {
    transport,
    resolver,
    egress: new SafeEgressManager(resolver, transport),
    resolveTo: (host, ...addresses) => {
      overrides.set(host.toLowerCase(), addresses);
    },
  };
}
