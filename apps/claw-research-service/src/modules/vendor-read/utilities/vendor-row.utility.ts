import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { parseGenericMapping } from '../../search/utilities/generic-http-config.utility';
import { MICRO_USD_PER_USD, PLATFORM_READ_MODE_OF } from '../constants/vendor-read.constants';
import {
  actorConfigSchema,
  platformReadConfigSchema,
  type VendorFields,
} from '../schemas/vendor-read-config.schema';
import type { VendorReplySpec, VendorRow } from '../types/vendor-read.types';
import { actorInputError } from './actor-input.utility';
import { findCredentialKey } from './credential-key.utility';

const DEFAULT_HTTP_ITEMS = 20;
/** invariant(wire): a mapped HTTP read is a flat price per call; this is what the cap check holds for one when the row names none. */
const FALLBACK_CALL_MICRO_USD = 10_000;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** The fixed parameters and parameter names of a mapped row: the parts a mapping could use to carry a login. */
function mappingRequestParts(publicConfig: Record<string, unknown>): unknown {
  const request = record(record(publicConfig['mapping'])?.['request']);
  return request === null
    ? null
    : {
        fixed: request['fixed'],
        [String(request['queryParam'])]: null,
        ...(typeof request['countParam'] === 'string' ? { [request['countParam']]: null } : {}),
        ...(typeof request['countryParam'] === 'string' ? { [request['countryParam']]: null } : {}),
        ...(typeof request['languageParam'] === 'string'
          ? { [request['languageParam']]: null }
          : {}),
      };
}

/**
 * Why a vendor row's config cannot be saved, as a fixed sentence, or null. It runs for every kind, because a
 * login, cookie, session, token or private-profile option must never be configurable (ADR-309 item 2):
 * - the actor input template and the read block of any row;
 * - the fixed parameters and parameter names of a mapped row;
 * - for ACTOR_RUN, a valid `actor` block (an actor id of the right shape, placeholders as whole values, a money cap).
 */
export function vendorReadConfigError(kind: string, publicConfig: unknown): string | null {
  const config = record(publicConfig);
  if (config === null) {
    return kind === (SearchProviderKind.ACTOR_RUN as string)
      ? 'An actor provider needs an actor block in its public config.'
      : null;
  }
  const credential =
    findCredentialKey(config['actor']) ??
    findCredentialKey(config['read']) ??
    findCredentialKey(mappingRequestParts(config));
  if (credential !== null) {
    return `${credential} asks for a login, cookie, session, token or private-profile setting. Vendor reads are for public content only.`;
  }
  if (config['read'] !== undefined && !platformReadConfigSchema.safeParse(config['read']).success) {
    return 'The read block is not valid. Name a platform and what it reads, and plain dotted field paths.';
  }
  if (kind !== (SearchProviderKind.ACTOR_RUN as string)) {
    return null;
  }
  const actor = actorConfigSchema.safeParse(config['actor']);
  return !actor.success
    ? 'The actor block is not valid. Check the actor id, the input, the field paths, the item limit and the money cap.'
    : actorInputError(actor.data.input);
}

function specOf(itemsPath: string, fields: VendorFields, maxItems: number): VendorReplySpec {
  return { itemsPath, fields, maxItems };
}

/**
 * A provider row reduced to a vendor row, or null when it is not a usable one: wrong kind, no read block, a block
 * or an actor that does not pass the same checks as on save (a row edited in the database is not trusted).
 * The key is never part of it.
 */
export function toVendorRow(provider: {
  id: string;
  name: string;
  kind: string;
  publicConfig: unknown;
  costMicroUsdPerCall: number | null;
}): VendorRow | null {
  if (vendorReadConfigError(provider.kind, provider.publicConfig) !== null) {
    return null;
  }
  const config = record(provider.publicConfig);
  const read = platformReadConfigSchema.safeParse(config?.['read']);
  if (!read.success) {
    return null;
  }
  const base = {
    providerId: provider.id,
    name: provider.name,
    platform: read.data.platform,
    what: read.data.what,
    mode: PLATFORM_READ_MODE_OF[read.data.what],
  };
  if (provider.kind === (SearchProviderKind.ACTOR_RUN as string)) {
    const actor = actorConfigSchema.parse(config?.['actor']);
    return {
      ...base,
      kind: 'ACTOR_RUN',
      actor,
      spec: specOf(actor.itemsPath ?? '', actor.fields, actor.maxItems),
      reserveMicroUsd: Math.round(actor.maxChargeUsd * MICRO_USD_PER_USD),
    };
  }
  if (provider.kind !== (SearchProviderKind.GENERIC_HTTP as string)) {
    return null;
  }
  const mapping = parseGenericMapping(config);
  if (mapping === null) {
    return null;
  }
  const fields: VendorFields = read.data.fields ?? {
    title: mapping.response.fields.title,
    url: mapping.response.fields.url,
    ...(mapping.response.fields.snippet === undefined
      ? {}
      : { snippet: mapping.response.fields.snippet }),
    ...(mapping.response.fields.publishedAt === undefined
      ? {}
      : { publishedAt: mapping.response.fields.publishedAt }),
  };
  return {
    ...base,
    kind: 'GENERIC_HTTP',
    actor: null,
    spec: specOf(
      read.data.itemsPath ?? mapping.response.itemsPath,
      fields,
      read.data.maxItems ?? DEFAULT_HTTP_ITEMS,
    ),
    reserveMicroUsd: provider.costMicroUsdPerCall ?? FALLBACK_CALL_MICRO_USD,
  };
}
