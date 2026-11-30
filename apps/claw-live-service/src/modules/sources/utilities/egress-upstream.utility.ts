import { request as httpRequest } from 'node:http';
import { isIP } from 'node:net';

import { unbracketHost } from '../../../common/utilities/network-address.utility';
import type { EgressTarget, EgressTunnel } from '../types/egress.types';

/** The upstream egress proxy of `http://host:port`, or null when it is anything else. */
export function parseEgressUpstream(value: string): EgressTarget | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  const plain =
    url.protocol === 'http:' &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '';
  return !plain || url.hostname === '' || url.port === ''
    ? null
    : { host: unbracketHost(url.hostname), port: Number(url.port) };
}

/** `host:port` as a CONNECT line writes it. */
function authority(target: EgressTarget): string {
  const host = isIP(target.host) === 6 ? `[${target.host}]` : target.host;
  return `${host}:${String(target.port)}`;
}

/**
 * Asks the upstream proxy for a raw connection to `target` (HTTP CONNECT). Never throws: a refusal
 * answers with its status and no socket, an unreachable or silent upstream with neither.
 */
export function openEgressTunnel(
  upstream: EgressTarget,
  target: EgressTarget,
  timeoutMs: number,
): Promise<EgressTunnel> {
  return new Promise((resolve) => {
    const path = authority(target);
    const outgoing = httpRequest({
      host: upstream.host,
      port: upstream.port,
      method: 'CONNECT',
      path,
      headers: { host: path },
      agent: false,
    });
    const timer = setTimeout(() => outgoing.destroy(), timeoutMs);
    const settle = (tunnel: EgressTunnel): void => {
      clearTimeout(timer);
      resolve(tunnel);
    };
    outgoing.on('connect', (response, socket, head) => {
      const status = response.statusCode ?? 0;
      if (status !== 200) {
        socket.destroy();
        settle({ socket: null, status });
        return;
      }
      if (head.length > 0) socket.unshift(head);
      settle({ socket, status });
    });
    outgoing.on('error', () => settle({ socket: null, status: null }));
    outgoing.on('close', () => settle({ socket: null, status: null }));
    outgoing.end();
  });
}
