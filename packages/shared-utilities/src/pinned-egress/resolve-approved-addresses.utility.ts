import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import {
  isCloudMetadataHost,
  isInternalHostname,
  isPublicIpAddress,
  unbracketHost,
} from '../network-address/network-address.utility';
import { PINNED_DNS_TIMEOUT_MS } from './pinned-egress.constants';
import { PinnedEgressError } from './pinned-egress.error';
import { PinnedEgressErrorCode } from './pinned-egress-error-code.enum';
import type { AddressPolicyOptions, AddressResolver, ApprovedAddress } from './pinned-egress.types';

/**
 * The one judgement every pinned connection is built on: resolve a host ONCE, check EVERY answer,
 * and hand back only addresses that passed. The caller connects to those addresses and to nothing
 * else, so the name is never resolved again between the check and the connection (DNS
 * rebinding). The ranges are the shared table (`network-address/`), mapped and NAT64 IPv6 forms
 * included.
 *
 * One private answer among public ones refuses the whole name: which one a client would pick is
 * not ours to guess.
 */
export async function resolveApprovedAddresses(
  hostname: string,
  options: AddressPolicyOptions,
): Promise<ApprovedAddress[]> {
  const host = unbracketHost(hostname);
  assertAllowedName(host, options.allowPrivate);
  const answers = isIP(host) === 0 ? await resolveWithTimeout(host, options) : [host];
  if (answers.length === 0) {
    throw unresolved(host);
  }
  return answers.map((address) => approve(host, address, options.allowPrivate));
}

/** Refused on the name alone, before any lookup. */
function assertAllowedName(host: string, allowPrivate: boolean): void {
  if (host === '') {
    throw unresolved(host);
  }
  if (isCloudMetadataHost(host)) {
    throw new PinnedEgressError(
      PinnedEgressErrorCode.METADATA_ADDRESS,
      `refusing the cloud metadata host ${host}`,
    );
  }
  if (!allowPrivate && isIP(host) === 0 && isInternalHostname(host)) {
    throw blocked(`refusing the internal host name ${host}`);
  }
}

function approve(host: string, address: string, allowPrivate: boolean): ApprovedAddress {
  const family = isIP(address);
  if (family !== 4 && family !== 6) {
    throw unresolved(host);
  }
  if (isCloudMetadataHost(address)) {
    throw new PinnedEgressError(
      PinnedEgressErrorCode.METADATA_ADDRESS,
      `${host} resolves to a cloud metadata address`,
    );
  }
  if (!allowPrivate && !isPublicIpAddress(address)) {
    throw blocked(`${host} resolves to a private or reserved address`);
  }
  return { address, family };
}

async function systemResolve(host: string): Promise<readonly string[]> {
  const answers = await lookup(host, { all: true, verbatim: true });
  return answers.map((answer) => answer.address);
}

/** A lookup that fails or never answers is a refusal, never an unchecked connection. */
async function resolveWithTimeout(
  host: string,
  options: AddressPolicyOptions,
): Promise<readonly string[]> {
  const resolve: AddressResolver = options.resolve ?? systemResolve;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_done, fail) => {
    timer = setTimeout(() => fail(unresolved(host)), options.dnsTimeoutMs ?? PINNED_DNS_TIMEOUT_MS);
  });
  try {
    return await Promise.race([resolve(host), timeout]);
  } catch (error: unknown) {
    throw error instanceof PinnedEgressError ? error : unresolved(host);
  } finally {
    clearTimeout(timer);
  }
}

function unresolved(host: string): PinnedEgressError {
  return new PinnedEgressError(
    PinnedEgressErrorCode.UNRESOLVED,
    `${host} did not resolve to any address`,
  );
}

function blocked(message: string): PinnedEgressError {
  return new PinnedEgressError(PinnedEgressErrorCode.BLOCKED_ADDRESS, message);
}
