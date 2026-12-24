import { randomUUID } from 'node:crypto';

import {
  PLATFORM_CARDS_METADATA_KEY,
  PLUGIN_REFS_MAX,
  PLUGIN_REFS_METADATA_KEY,
  PLUGIN_RUN_ID_MAX,
} from '../constants/plugin-tools.constants';
import { pluginRefSchema } from '../dto/plugin-fields.dto';
import type { AssembledContext, PluginTurn } from '../types/context.types';
import type { MessageRoutedData } from '../types/execution.types';
import type { PluginRef } from '../types/plugin-tools.types';
import { currentLabRun } from './lab-run.utility';

/**
 * The refs a message carries, read defensively from its metadata JSON.
 * Anything malformed is dropped rather than failing the turn, duplicates
 * (same install and tool) collapse, and the list is capped.
 */
export function readPluginRefs(metadata: unknown): PluginRef[] {
  if (typeof metadata !== 'object' || metadata === null) return [];
  const raw: unknown = Reflect.get(metadata, PLUGIN_REFS_METADATA_KEY);
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const refs: PluginRef[] = [];
  for (const entry of raw) {
    const parsed = pluginRefSchema.safeParse(entry);
    if (!parsed.success) continue;
    const key = `${parsed.data.installId}:${parsed.data.toolName ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(parsed.data);
    if (refs.length === PLUGIN_REFS_MAX) break;
  }
  return refs;
}

/** The request refs when the surface sent some, otherwise the latest user turn's. */
export function pluginRefsFor(
  requested: readonly PluginRef[] | undefined,
  latestUserMetadata: unknown,
): PluginRef[] {
  return requested !== undefined && requested.length > 0
    ? readPluginRefs({ [PLUGIN_REFS_METADATA_KEY]: requested })
    : readPluginRefs(latestUserMetadata);
}

export function withPluginRefs(
  context: AssembledContext,
  refs: readonly PluginRef[],
  turn?: PluginTurn,
): AssembledContext {
  if (refs.length === 0) return context;
  return turn === undefined
    ? { ...context, pluginRefs: refs }
    : { ...context, pluginRefs: refs, pluginTurn: turn };
}

export function withoutPluginRefs(context: AssembledContext): AssembledContext {
  // The platform fields go with the refs: every tool round re-enters the chokepoint with the context stripped,
  // and one that still carried them would start a second loop inside the first.
  const { pluginRefs: _dropped, platformAuto: _auto, platformNotices: _notices, ...rest } = context;
  return rest;
}

export function hasPluginRefs(context: AssembledContext | undefined): boolean {
  return (context?.pluginRefs?.length ?? 0) > 0;
}

/**
 * True when the plugin loop must run: tools to offer, or a platform notice to put on the answer (the user
 * declined or did not finish connecting, so the model answers plainly and says so).
 */
export function needsPluginLoop(context: AssembledContext | undefined): boolean {
  return hasPluginRefs(context) || (context?.platformNotices?.length ?? 0) > 0;
}

/**
 * The `pluginRefs` and `platformCards` keys for a user message's metadata, or nothing when there are none. Both are
 * stored with the user's message so the turn that answers it (a lane, a tier, a redelivery) reads the same.
 */
export function pluginRefsMetadata(
  refs: readonly PluginRef[] | undefined,
  platformCards?: boolean,
): {
  pluginRefs?: PluginRef[];
  platformCards?: true;
} {
  const clean = pluginRefsFor(refs, undefined);
  return {
    ...(clean.length === 0 ? {} : { [PLUGIN_REFS_METADATA_KEY]: clean }),
    ...(platformCards === true ? { [PLATFORM_CARDS_METADATA_KEY]: true as const } : {}),
  };
}

/** True when the user message was sent by a client that can show a connect or approval card. */
export function readPlatformCards(metadata: unknown): boolean {
  return (
    typeof metadata === 'object' &&
    metadata !== null &&
    Reflect.get(metadata, PLATFORM_CARDS_METADATA_KEY) === true
  );
}

/**
 * The turn's context, marked as one the client can show a connect or approval card for when the stored user message
 * says so. The flag is stored with the message when it is SENT; an edit or a Regenerate carries none of its own and
 * re-reads this one, so it cannot be granted (or lost) afterwards.
 */
export function withPlatformCards(
  context: AssembledContext,
  userMetadata: unknown,
): AssembledContext {
  return readPlatformCards(userMetadata) ? { ...context, platformCards: true } : context;
}

/** The run id of a user request: the user message plus what tells one delivery of it from a re-run (never empty). */
export function runIdOf(messageId: string | undefined, stamp?: string): string {
  const base = messageId === undefined || messageId === '' ? randomUUID() : messageId;
  return (stamp === undefined || stamp === '' ? base : `${base}@${stamp}`).slice(
    0,
    PLUGIN_RUN_ID_MAX,
  );
}

/**
 * The run id of a normal chat turn, from the request that started it: the user message plus the moment the sender
 * published it (`requestedAt`, which routing copies onto message.routed). A redelivered message.created is routed
 * again and stamped again by routing, but it is the same request, so it keeps the same run (the ledger and the
 * consent stay bound to it). Regenerate and an edit publish a new request, so they are a new run. A decision from an
 * older routing-service has no `requestedAt`: its own `timestamp` stands in, as before.
 */
export function routedRunIdOf(
  payload: Pick<MessageRoutedData, 'messageId' | 'requestedAt' | 'timestamp'>,
): string {
  return runIdOf(payload.messageId, payload.requestedAt ?? payload.timestamp);
}

/**
 * The run id of a lab: the same rule as normal chat (`runIdOf(messageId, stamp)`), with the moment the lab run
 * started as the stamp. A re-run of the same message is a new run; every step of one run shares one id. A build outside
 * a lab run (no stamp) is the bare message id, as before.
 */
export function labRunIdOf(messageId: string | undefined): string {
  return runIdOf(messageId, currentLabRun()?.startedAt);
}
