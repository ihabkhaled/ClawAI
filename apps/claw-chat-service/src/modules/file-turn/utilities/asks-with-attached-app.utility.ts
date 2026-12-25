import { hasName } from '../../chat-messages/utilities/platform-names.utility';
import { readPluginRefs } from '../../chat-messages/utilities/plugin-refs.utility';
import {
  APP_ASK_AFTER,
  APP_ASK_AFTER_CUE,
  APP_ASK_PHRASES,
  APP_CUE_FILLERS,
  APP_CUE_INSTEAD,
  APP_CUE_NEGATIONS,
  APP_CUE_WORDS,
  APP_LATER_UNSPACED,
  APP_LATER_WORDS,
  APP_LOOK_AFTER,
  APP_NAME_MIN_LETTERS,
  APP_NO_REFUSES,
  APP_REFUSED_AFTER,
  APP_REFUSED_BEFORE,
  APP_SHARED_WORDS,
  APP_UNCUED_NOT_AFTER,
  APP_UNCUED_NOT_BEFORE,
  APP_UNCUED_SCRIPT_AFTER,
  APP_UNCUED_SCRIPT_BEFORE,
  APP_USED_LATER_AFTER,
  APP_USER_DOES_IT,
  DOCUMENT_CONTAINER_WORDS,
  STORED_SOURCE_PREFIXES,
} from '../constants/attached-app.constants';
import type { AppTurnRequest } from '../types/file-turn.types';
import { latestUserMessage } from './file-candidates.utility';

/** Lower case, with "draw.io" and "diagrams-net" read as one word each. */
function plain(text: string): string {
  return text.toLowerCase().replaceAll(/(?<=[a-z0-9])[.-](?=[a-z0-9])/g, '');
}

/** The names an app goes by: its label, each side of a bracket, and its first word when that names it. */
function namesOf(label: string): string[] {
  const parts = plain(label)
    .split(/[(),]/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  const first = parts[0]?.split(' ')[0] ?? '';
  const short = APP_SHARED_WORDS.has(first) ? [] : [first];
  return [...parts, ...short].filter((name) => name.length >= APP_NAME_MIN_LETTERS);
}

/** Whether the words just before a name hand the work to it. */
function cued(before: string, after: string): boolean {
  const words = before
    .split(/[\s,:;()]+/)
    .filter((word) => word !== '' && !APP_CUE_FILLERS.has(word));
  const cue = words.at(-1) ?? '';
  const refused =
    APP_CUE_NEGATIONS.has(words.at(-2) ?? '') ||
    words.slice(-3, -1).join(' ') === APP_CUE_INSTEAD.join(' ');
  if (refused || APP_NO_REFUSES.test(before)) return false;
  const lastTwo = words.slice(-2).join(' ');
  return (
    APP_CUE_WORDS.has(cue) ||
    APP_ASK_PHRASES.includes(lastTwo) ||
    (before.trimEnd().endsWith(APP_ASK_AFTER_CUE) && APP_ASK_AFTER.test(after))
  );
}

/** A language with no cue word before the name: see APP_UNCUED_SCRIPT_BEFORE. */
function namedInUncuedScript(before: string, after: string): boolean {
  const left = before.trimEnd();
  const right = after.trimStart();
  return !APP_UNCUED_SCRIPT_BEFORE.test(left) && !APP_UNCUED_SCRIPT_AFTER.test(right)
    ? false
    : !APP_UNCUED_NOT_BEFORE.test(left) && !APP_UNCUED_NOT_AFTER.test(right);
}

/** The user says they will take it to the app later, so it is made here. */
function usedLater(before: string, after: string): boolean {
  const clause = before.split(/[.,;:!?()\n]/).at(-1) ?? '';
  const lastWords = clause.trim().split(/\s+/).slice(-3).join(' ');
  return (
    APP_USER_DOES_IT.test(clause) ||
    APP_LATER_WORDS.test(lastWords) ||
    APP_LATER_UNSPACED.test(clause) ||
    APP_USED_LATER_AFTER.test(after)
  );
}

function handsWorkTo(text: string, name: string): boolean {
  // Every place the name stands, each judged by what comes before it.
  const parts = text.split(name);
  return (
    hasName(text, name) &&
    parts.slice(1).some((_part, index) => {
      const before = parts.slice(0, index + 1).join(name);
      const after = parts.slice(index + 1).join(name);
      if (APP_LOOK_AFTER.test(after.trimStart())) return false;
      if (APP_REFUSED_BEFORE.test(before) || APP_REFUSED_AFTER.test(after)) return false;
      if (usedLater(before, after)) return false;
      return cued(before, after) || namedInUncuedScript(before, after);
    })
  );
}

/** An uploaded or earlier made file of the user's is part of the request. */
function bringsStoredFile({ turnIntent }: AppTurnRequest, metadata: unknown): boolean {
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
 * brings no file of the user's: the app does the work, not the file, image, video or audio maker.
 * No call and no model.
 */
export function asksWithAttachedApp(request: AppTurnRequest): boolean {
  const latest = latestUserMessage(request.messages);
  if (latest === undefined) return false;
  const refs = readPluginRefs(latest.metadata);
  if (refs.length === 0 || bringsStoredFile(request, latest.metadata)) return false;
  const text = plain(latest.content);
  const wantsDocument = DOCUMENT_CONTAINER_WORDS.some((word) => hasName(text, word));
  return !wantsDocument && refs.some((ref) => namesOf(ref.label).some((n) => handsWorkTo(text, n)));
}
