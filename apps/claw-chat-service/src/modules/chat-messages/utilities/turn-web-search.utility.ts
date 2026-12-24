import { VENDOR_TOOL_SUPPORT } from '../../vendor-tools/constants/vendor-tool.constants';
import {
  PICKED_SEARCH_MODES,
  PRIVATE_NAME_PATTERN,
  PRIVATE_SPAN_PATTERN,
  SEARCH_QUERY_MIN_WORDS,
  TOOL_HONESTY_NOTE,
  WEB_OFF_NOTE,
} from '../constants/turn-web-search.constants';
import type { AssembledContext } from '../types/context.types';
import { hasPluginRefs } from './plugin-refs.utility';
import { userAllowedWeb } from './search-continuation.utility';

// What one turn may search: the user's research switch, a search already made, and the connected apps on the turn.

function latestUserMetadata(context: AssembledContext): Record<string, unknown> | null {
  const message = [...context.threadMessages].reverse().find((entry) => entry.role === 'USER');
  const metadata: unknown = message?.metadata;
  return typeof metadata === 'object' && metadata !== null
    ? (metadata as Record<string, unknown>)
    : null;
}

/** The user turned web research off. NONE is stored as nothing, and the API reads an absent mode as NONE. */
export function turnWebSearchOff(context: AssembledContext): boolean {
  return !userAllowedWeb(latestUserMetadata(context));
}

/** Our own research or search already ran (or was asked for) for this question. */
export function turnAlreadySearched(context: AssembledContext): boolean {
  return (
    context.ownSearchRan === true ||
    context.researchRequested ||
    context.researchEvidence.length > 0 ||
    latestUserMetadata(context)?.['research'] !== undefined
  );
}

/** A connected app or plugin is on this turn: its words name private things. */
export function isConnectedAppTurn(context: AssembledContext): boolean {
  return hasPluginRefs(context) || (context.platformNotices?.length ?? 0) > 0;
}

/**
 * What search-first may send to the search providers for this turn, or null for no search. Never with research off. On
 * a connected-app turn only a search the user picked by hand runs, without the words shaped like private names.
 */
export function searchFirstQuery(context: AssembledContext, userPrompt: string): string | null {
  if (turnWebSearchOff(context)) return null;
  if (!isConnectedAppTurn(context)) return userPrompt;
  const mode = latestUserMetadata(context)?.['researchMode'];
  if (typeof mode !== 'string' || !PICKED_SEARCH_MODES.has(mode)) return null;
  const words = userPrompt
    .replaceAll(PRIVATE_SPAN_PATTERN, ' ')
    .split(/\s+/u)
    .filter((word) => word.length > 0 && !PRIVATE_NAME_PATTERN.test(word));
  return words.length < SEARCH_QUERY_MIN_WORDS ? null : words.join(' ');
}

/** Tells a model that could have vendor tools not to claim one it did not use, and that the web is off when it is. */
export function withToolHonestyNote(context: AssembledContext, provider: string): AssembledContext {
  if (!Object.hasOwn(VENDOR_TOOL_SUPPORT, provider.trim().toUpperCase())) return context;
  const notes = turnWebSearchOff(context)
    ? `${TOOL_HONESTY_NOTE}\n${WEB_OFF_NOTE}`
    : TOOL_HONESTY_NOTE;
  const prompt = context.systemPrompt?.trim() ?? '';
  return { ...context, systemPrompt: prompt.length === 0 ? notes : `${prompt}\n\n${notes}` };
}
