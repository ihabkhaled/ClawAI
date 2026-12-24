import { Injectable } from '@nestjs/common';

import { EgressErrorCode } from '../../../common/enums/egress-error-code.enum';
import { OAuthDiscoveryFailure } from '../../../common/enums/oauth-discovery-failure.enum';
import { EgressError } from '../../egress/errors/egress.error';
import { SafeEgressManager } from '../../egress/managers/safe-egress.manager';
import { OAUTH_DISCOVERY_RESPONSE_MAX_BYTES } from '../constants/oauth-discovery.constants';
import { OAuthDiscoveryError } from '../errors/oauth-discovery.error';
import { type DiscoveryJson } from '../types/oauth-discovery.types';
import { parseJson } from '../utilities/parse-json.utility';

const REFUSALS: ReadonlySet<EgressErrorCode> = new Set([
  EgressErrorCode.BLOCKED_URL,
  EgressErrorCode.BLOCKED_ADDRESS,
  EgressErrorCode.HOST_NOT_ALLOWED,
  EgressErrorCode.REDIRECT_BLOCKED,
  EgressErrorCode.TOO_MANY_REDIRECTS,
]);

/**
 * The reads and the one registration call of MCP authorization discovery. Every address here came from a
 * server we do not control, so each goes through SafeEgressManager: public addresses only, pinned, no
 * redirect, bounded size and time. A failure is a code, never a body or a header.
 */
@Injectable()
export class OAuthDiscoveryClient {
  constructor(private readonly egress: SafeEgressManager) {}

  /** A GET. A status other than 200 is returned, not thrown: the caller decides what 401 or 404 means. */
  async get(url: string, timeoutMs: number): Promise<DiscoveryJson> {
    try {
      const response = await this.egress.request({
        url,
        method: 'GET',
        headers: { accept: 'application/json' },
        timeoutMs,
        maxResponseBytes: OAUTH_DISCOVERY_RESPONSE_MAX_BYTES,
      });
      return {
        status: response.status,
        challenge: response.headers['www-authenticate'] ?? null,
        json: response.status === 200 ? parseJson(response.body) : null,
      };
    } catch (error) {
      throw this.unreachable(error);
    }
  }

  /** The dynamic client registration call (RFC 7591). Returns the parsed answer on 200 or 201. */
  async register(
    url: string,
    document: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<unknown> {
    try {
      const response = await this.egress.request({
        url,
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(document),
        timeoutMs,
        maxResponseBytes: OAUTH_DISCOVERY_RESPONSE_MAX_BYTES,
      });
      if (response.status !== 200 && response.status !== 201) {
        throw new OAuthDiscoveryError(OAuthDiscoveryFailure.REGISTRATION_FAILED);
      }
      return parseJson(response.body);
    } catch (error) {
      if (error instanceof OAuthDiscoveryError) throw error;
      throw this.unreachable(error);
    }
  }

  private unreachable(error: unknown): OAuthDiscoveryError {
    // A refusal (private address, bad port, redirect) is a refusal to use the address, not an outage.
    return new OAuthDiscoveryError(
      error instanceof EgressError && REFUSALS.has(error.code)
        ? OAuthDiscoveryFailure.ENDPOINT_NOT_ALLOWED
        : OAuthDiscoveryFailure.UNREACHABLE,
    );
  }
}
