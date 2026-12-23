import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { TargetKind } from '../../../common/enums/target-kind.enum';
import { isPlainRecord } from '../../../common/utilities/is-plain-record.utility';
import { PLATFORM_SEED_BY_SLUG } from '../../admin-curation/constants/platform-seeds';
import {
  NO_TEXT_TYPES,
  SCHEMA_LIST_KEYWORDS,
  SCHEMA_MAP_KEYWORDS,
  SCHEMA_PART_KEYWORDS,
  SCHEMA_SINGLE_KEYWORDS,
} from '../constants/free-text-schema.constants';
import { SCHEMA_SEARCH_DEPTH } from '../constants/runtime.constants';
import { type InvokeTarget } from '../types/invoke.types';

/** True when the call leaves our network: a remote server, a public-web reader, or a named outside host. */
function reachesOutside(target: InvokeTarget): boolean {
  if (target.kind === TargetKind.SERVER) return true;
  if (target.runtimeKind === RuntimeKind.MCP_REMOTE) return true;
  const network = target.manifest.network;
  return network.publicWeb || network.hosts.length > 0;
}

/** A subschema position: `false` takes nothing, `true` takes anything, anything else is read as a schema. */
function partTakesFreeText(part: unknown, depth: number): boolean {
  if (part === false) return false;
  if (part === true) return true;
  return takesFreeText(part, depth);
}

/** The `type` keyword as a list, or undefined when it is not a shape we know (an unknown name, a number). */
function readTypes(schema: Record<string, unknown>): string[] | undefined {
  const raw = schema['type'];
  if (raw === undefined) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const known = list.every(
    (name): name is string =>
      typeof name === 'string' && (name === 'string' || NO_TEXT_TYPES.includes(name)),
  );
  return known ? list : undefined;
}

/** True when any subschema held by a keyword of the three shapes (list, map, single) can take free text. */
function anyPartTakesFreeText(schema: Record<string, unknown>, depth: number): boolean {
  const keywords = new Map(Object.entries(schema));
  for (const keyword of SCHEMA_LIST_KEYWORDS) {
    const list = keywords.get(keyword);
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.some((part) => partTakesFreeText(part, depth))) return true;
  }
  for (const keyword of SCHEMA_MAP_KEYWORDS) {
    const map = keywords.get(keyword);
    if (map === undefined) continue;
    if (!isPlainRecord(map) || Object.values(map).some((part) => partTakesFreeText(part, depth))) {
      return true;
    }
  }
  for (const keyword of SCHEMA_SINGLE_KEYWORDS) {
    const part = keywords.get(keyword);
    if (part !== undefined && partTakesFreeText(part, depth)) return true;
  }
  const items = schema['items'];
  return Array.isArray(items)
    ? items.some((part) => partTakesFreeText(part, depth))
    : items !== undefined && partTakesFreeText(items, depth);
}

/**
 * True unless the schema PROVES no free text can go in: a URL or free text may go in wherever a string is not
 * fixed to a list of values. A shape this function does not fully understand (an array `type`, `anyOf` / `oneOf` /
 * `allOf`, `$ref`, a field with no `type`, an object that lets other fields in, an array with no item schema) counts
 * as free text: unknown means ask. Only enum / const and boolean / number-only shapes are not free text.
 */
export function takesFreeText(schema: unknown, depth = 0): boolean {
  if (!isPlainRecord(schema)) return true;
  if (depth >= SCHEMA_SEARCH_DEPTH) return true;
  if (schema['enum'] !== undefined || schema['const'] !== undefined) return false;
  if (schema['$ref'] !== undefined) return true;
  const types = readTypes(schema);
  if (types === undefined || types.includes('string')) return true;
  const describesParts = Object.entries(schema).some(
    ([keyword, part]) => part !== undefined && SCHEMA_PART_KEYWORDS.includes(keyword),
  );
  if (types.length === 0 && !describesParts) return true;
  const untypedElements =
    types.includes('array') && schema['items'] === undefined && schema['prefixItems'] === undefined;
  return untypedElements || anyPartTakesFreeText(schema, depth + 1);
}

/**
 * Could this call carry text we hold (an account's private data, a document) to a third party? A tool that
 * reaches outside and takes a URL or free text can: a poisoned page may ask for `https://evil/?d=<private text>`.
 * A tool that only computes locally, or only takes fixed choices, cannot.
 */
export function sendsTextOutside(target: InvokeTarget): boolean {
  return reachesOutside(target) && takesFreeText(target.inputSchema);
}

/**
 * True when the catalogue says the platform itself is the only party that receives what this READ tool is given. The
 * fact is data: a curated platform's seed lists the tools a person read (`readTools`) and, among them, the ones that
 * hand an address or text on to somebody else (`outsideReadTools`). Anything the seed does not vouch for (another
 * platform, a user's own server, a tool nobody listed) is NOT known to be platform-only.
 */
export function platformIsOnlyRecipient(target: InvokeTarget): boolean {
  if (target.kind !== TargetKind.CATALOG || target.runtimeKind !== RuntimeKind.MCP_REMOTE) {
    return false;
  }
  const seed = PLATFORM_SEED_BY_SLUG.get(target.slug);
  if (seed === undefined) return false;
  // The vendor's own spelling is what the seed lists; a signed-in tool list keeps it beside the local name.
  const vendorName = target.remoteName ?? target.toolName;
  const curated = seed.readTools?.includes(vendorName) === true;
  return curated && seed.outsideReadTools?.includes(vendorName) !== true;
}

/**
 * Must a READ call of a turn that holds untrusted content ask first? It can carry text to somebody else when it
 * reaches outside and takes a URL or free text, unless the account is connected and the catalogue says the platform
 * itself is the only recipient. A connected account does not make a tool safe: unknown means ask.
 */
export function mayCarryTextOutside(target: InvokeTarget): boolean {
  return (
    sendsTextOutside(target) &&
    !(target.accountConnected === true && platformIsOnlyRecipient(target))
  );
}
