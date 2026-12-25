import { hasName } from '../../chat-messages/utilities/platform-names.utility';
import { readPluginRefs } from '../../chat-messages/utilities/plugin-refs.utility';
import {
  APP_CUE_FILLERS,
  APP_CUE_NEGATIONS,
  APP_CUE_WORDS,
  APP_NAME_MIN_LETTERS,
  DOCUMENT_CONTAINER_WORDS,
  STORED_SOURCE_PREFIXES,
} from '../constants/attached-app.constants';
import type { FileTurnRequest } from '../types/file-turn.types';
import { latestUserMessage } from './file-candidates.utility';

/** Lower case, with "draw.io" and "diagrams-net" read as one word each. */
function plain(text: string): string {
  return text.toLowerCase().replaceAll(/(?<=[a-z0-9])[.-](?=[a-z0-9])/g, '');
}

/** The names an app goes by: its label, each side of a bracket, and its first word. */
function namesOf(label: string): string[] {
  const parts = plain(label)
    .split(/[(),]/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const first = parts[0]?.split(' ')[0] ?? '';
  return [...parts, first].filter((name) => name.length >= APP_NAME_MIN_LETTERS);
}

/** Whether the words just before a name hand the work to it. */
function cued(before: string): boolean {
  const words = before
    .split(/[\s,:;()]+/)
    .filter((word) => word !== '' && !APP_CUE_FILLERS.has(word));
  const cue = words.at(-1) ?? '';
  return APP_CUE_WORDS.has(cue) && !APP_CUE_NEGATIONS.has(words.at(-2) ?? '');
}

function handsWorkTo(text: string, name: string): boolean {
  // Every place the name stands, each judged by what comes before it.
  const before = text.split(name).slice(0, -1);
  return (
    hasName(text, name) &&
    before.some((_part, index) => cued(before.slice(0, index + 1).join(name)))
  );
}

/** An uploaded or earlier made file of the user's is part of the request. */
function bringsStoredFile({ turnIntent }: FileTurnRequest, metadata: unknown): boolean {
  const ids: unknown =
    typeof metadata === 'object' && metadata !== null ? Reflect.get(metadata, 'fileIds') : [];
  return (
    (Array.isArray(ids) && ids.length > 0) ||
    (turnIntent?.file?.sources ?? []).some((handle) =>
      STORED_SOURCE_PREFIXES.some((prefix) => handle.startsWith(prefix)),
    )
  );
}

/**
 * True when the message says "with / using <an app attached to it>" and names no document container and
 * brings no file of the user's: the app does the work, not the file maker. No call and no model.
 */
export function asksWithAttachedApp(request: FileTurnRequest): boolean {
  const latest = latestUserMessage(request.messages);
  if (latest === undefined) return false;
  const refs = readPluginRefs(latest.metadata);
  if (refs.length === 0 || bringsStoredFile(request, latest.metadata)) return false;
  const text = plain(latest.content);
  const wantsDocument = DOCUMENT_CONTAINER_WORDS.some((word) => hasName(text, word));
  return !wantsDocument && refs.some((ref) => namesOf(ref.label).some((n) => handsWorkTo(text, n)));
}
