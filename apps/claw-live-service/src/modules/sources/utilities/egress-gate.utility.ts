import { EgressProxy } from '../adapters/egress-proxy.adapter';
import {
  EGRESS_CONNECT_TIMEOUT_MS,
  EGRESS_GATE_LISTEN_HOST,
  EGRESS_GATE_MAX_CONNECTIONS,
  EGRESS_GATE_PORT,
  EGRESS_IDLE_TIMEOUT_MS,
  EGRESS_WEB_PORTS,
} from '../constants/egress.constants';
import { SourceUrlGuardService } from '../services/source-url-guard.service';
import type { EgressTarget } from '../types/egress.types';
import { createEgressAddressRule, localNetworks } from './egress-target.utility';

/**
 * The `highlight-egress` container (ADR-237): the egress guard as the only way from the highlight
 * worker to the internet. It resolves every name itself, refuses the whole request when any answer
 * is private, loopback, link-local (cloud metadata), reserved or on one of its own networks, dials
 * only an address it checked, and allows the web ports only. It has no byte cap (the worker's own
 * per-run proxy counts and caps), logs no destination and holds no secret.
 */
export function startEgressGate(
  listen: EgressTarget = { host: EGRESS_GATE_LISTEN_HOST, port: EGRESS_GATE_PORT },
  keepClientHostForAddress = false,
): Promise<EgressProxy> {
  const guard = new SourceUrlGuardService();
  return EgressProxy.start({
    listen,
    keepClientHostForAddress,
    resolve: (host) => guard.resolveHost(host),
    isAllowed: createEgressAddressRule(localNetworks()),
    allowedPorts: EGRESS_WEB_PORTS,
    maxDownstreamBytes: null,
    connectTimeoutMs: EGRESS_CONNECT_TIMEOUT_MS,
    idleTimeoutMs: EGRESS_IDLE_TIMEOUT_MS,
    maxConnections: EGRESS_GATE_MAX_CONNECTIONS,
  });
}
