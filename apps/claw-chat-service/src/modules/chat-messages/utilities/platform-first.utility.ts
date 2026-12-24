import { FileAction, resolveFileFormat, type TurnIntentPayload } from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import { FileTurnOutcomeKind } from '../../file-turn/enums/file-turn-outcome-kind.enum';
import type { FileTurnOutcome } from '../../file-turn/types/file-turn.types';
import type { FileWork } from '../../file-turn/types/file-work.types';
import {
  OWN_SOURCE_HANDLE_PREFIXES,
  PLATFORM_ACTION_CUES,
  PLATFORM_HOLDABLE_FORMATS,
  PLATFORM_OBJECT_CUES,
  PLATFORM_SHORT_CUE_MAX_LETTERS,
} from '../constants/platform-first.constants';
import type { PlatformCandidate } from '../types/plugin-connect.types';
import type {
  DocumentWish,
  FileReading,
  PlatformFirstSignals,
} from '../types/platform-first.types';
import { namesProduct } from './platform-names.utility';
import { platformsOfLastAnswer } from './platform-need.utility';

const MAKING_ACTIONS: ReadonlySet<FileAction> = new Set([FileAction.CREATE, FileAction.CONVERT]);

/**
 * Whether the user wishes a document of its own, as routing's model read it in any language: a made or
 * converted file in a format the document maker supports. A format it cannot make ("js") is no wish,
 * and neither is an edit or a delete: those name something that already exists.
 */
export function documentWish(intent: FileReading): DocumentWish {
  if (!MAKING_ACTIONS.has(intent.action)) return null;
  const supported = intent.outputFormats.filter((name) => resolveFileFormat(name) !== null);
  if (supported.length === 0) return null;
  return supported.every((name) => PLATFORM_HOLDABLE_FORMATS.has(name.trim().toLowerCase()))
    ? 'TEXT'
    : 'DOCUMENT';
}

/** An attachment or a link of the message, or a stored file the reading points at. */
export function bringsOwnSource(
  intent: FileReading,
  latest: Pick<ChatMessage, 'metadata'>,
): boolean {
  const meta: unknown = latest.metadata;
  const attached =
    typeof meta === 'object' && meta !== null && hasItems(Reflect.get(meta, 'fileIds'));
  return (
    attached ||
    intent.sources.some((handle) =>
      OWN_SOURCE_HANDLE_PREFIXES.some((prefix) => handle.startsWith(prefix)),
    )
  );
}

function hasItems(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && /[\p{L}\p{N}]/u.test(char);
}

/** One cue in a lower-cased text: whole word when short and Latin, word start when Latin, anywhere otherwise. */
function hasCue(text: string, cue: string): boolean {
  const isLatin = /^[\p{Script=Latin}\s]+$/u.test(cue);
  let from = text.indexOf(cue);
  while (from >= 0) {
    if (!isLatin || startsWord(text, from, cue)) return true;
    from = text.indexOf(cue, from + 1);
  }
  return false;
}

function startsWord(text: string, from: number, cue: string): boolean {
  if (isWordChar(text[from - 1])) return false;
  const letters = cue.replaceAll(/\s/gu, '').length;
  return letters > PLATFORM_SHORT_CUE_MAX_LETTERS || !isWordChar(text[from + cue.length]);
}

/** The cue of a platform's objects in the message; only its actions when the message wishes a text file. */
export function platformCue(text: string, wish: DocumentWish): boolean {
  const lower = text.toLocaleLowerCase();
  const cues =
    wish === null ? [...PLATFORM_ACTION_CUES, ...PLATFORM_OBJECT_CUES] : PLATFORM_ACTION_CUES;
  return cues.some((cue) => hasCue(lower, cue));
}

/** A connected platform's own name or slug in the message: no word list, any language. */
export function namesPlatform(text: string, connected: readonly PlatformCandidate[]): boolean {
  const lower = text.toLocaleLowerCase();
  return connected.some(
    (candidate) =>
      namesProduct(lower, candidate.name) ||
      [candidate.name, candidate.slug.replaceAll('-', ' ')].some(
        (name) => name.length >= 3 && lower.includes(name.toLocaleLowerCase()),
      ),
  );
}

/** Whether the latest answered turn ran the tools of one of the connected platforms. */
export function lastTurnUsedPlatform(
  messages: readonly Pick<ChatMessage, 'role' | 'metadata'>[],
  connected: readonly PlatformCandidate[],
): boolean {
  const used = platformsOfLastAnswer(messages);
  return connected.some((candidate) => used.includes(candidate.slug));
}

/**
 * The one decision: file work gives the turn to the connected platform's tools. Never when the message
 * brings a source of its own or wishes a document (a platform's name inside "write me a PDF about
 * GitHub" is a topic). A text-file wish is left to the platform only for a platform action ("add
 * a.txt and commit it"); with no wish, a cue, the platform's name or a continued platform turn is enough.
 */
export function fileStepsAside(signals: PlatformFirstSignals): boolean {
  const { wish, hasConnected, ownSource, cue, named, continues } = signals;
  if (!hasConnected || ownSource || wish === 'DOCUMENT') return false;
  return wish === 'TEXT' ? cue : cue || named || continues;
}

/** The reading of a turn that file work stepped aside from: an ordinary text turn, with no file in it. */
export function textTurnIntent(intent: TurnIntentPayload): TurnIntentPayload {
  const { fileFormat: _format, file: _file, ...rest } = intent;
  return { ...rest, kind: 'TEXT' };
}

/** What the file step adds to the turn that goes on to a model: the file to write, or the platform hand-over. */
export function fileStepFields(
  files: FileTurnOutcome,
): { fileWork: FileWork } | { platformFirst: true } | Record<string, never> {
  if (files.kind === FileTurnOutcomeKind.WORK) return { fileWork: files.work };
  return files.kind === FileTurnOutcomeKind.NONE && files.platformFirst === true
    ? { platformFirst: true }
    : {};
}
