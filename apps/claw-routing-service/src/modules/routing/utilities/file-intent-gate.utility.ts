import {
  FILE_FORMAT_SAME,
  FileAction,
  FileInputFamily,
  type FileIntent,
  FileMissing,
  FileOpType,
  FileRefusal,
  type FileSourceHandle,
  resolveFileFormat,
  type TurnIntentKind,
} from '@claw/shared-types';
import {
  FILE_INTENT_MAX_REPLY,
  FILE_JOINING_OPS,
  FILE_LIBRARY_ACTIONS,
  FILE_LIBRARY_KINDS,
  FILE_NEEDS_SOURCE_ACTIONS,
  FILE_REPLY_COPIED,
  FILE_REPLY_LINK,
  FILE_WRITING_OPS,
  REWORDING_ACTIONS,
} from '../constants/file-intent-answer.constants';
import { FILE_FAMILY_BY_FORMAT } from '../constants/file-terms.constants';
import { FILE_UNKNOWN_LANGUAGE } from '../constants/file-text.constants';
import type {
  FileManifest,
  FileManifestItem,
  FileUnderstandingLimits,
  ModelFileAnswer,
} from '../types/file-understanding.types';
import {
  attachedNow,
  likelySource,
  newestCopies,
  newestVersion,
  sourcesFor,
  withLikelyFile,
} from './file-source.utility';
import { findFormatMentions, formatNamed } from './file-text.utility';

function ask(intent: FileIntent, missing: FileMissing, choices: string[] = []): FileIntent {
  return { ...intent, action: FileAction.ASK, ambiguity: { missing, choices } };
}

function refuse(intent: FileIntent, refusal: FileRefusal): FileIntent {
  return { ...intent, action: FileAction.REFUSE, refusal, ambiguity: null };
}

function isKnownHandle(handle: string, manifest: FileManifest): boolean {
  return (
    handle === 'PASTE' || handle === 'THREAD' || manifest.items.some((i) => i.handle === handle)
  );
}

/** The library query and the destination, only for the actions that read them. */
function libraryPart(answer: ModelFileAnswer): Pick<FileIntent, 'library' | 'destination'> {
  const asked = Object.entries(answer.library ?? {}).filter(([, value]) => value !== undefined);
  return {
    ...(FILE_LIBRARY_ACTIONS.has(answer.action) && asked.length > 0
      ? { library: Object.fromEntries(asked) }
      : {}),
    ...(answer.action === FileAction.SEND_FILE && answer.destination
      ? { destination: answer.destination }
      : {}),
  };
}

function isSentence(reply: string | undefined): reply is string {
  return reply !== undefined && reply !== '' && !reply.toLowerCase().startsWith(FILE_REPLY_COPIED);
}

function baseIntent(answer: ModelFileAnswer, confidence: number): FileIntent {
  const reply = answer.reply
    ?.replaceAll(FILE_REPLY_LINK, '')
    .slice(0, FILE_INTENT_MAX_REPLY)
    .trim();
  return {
    action: answer.action,
    sources: answer.sources as FileSourceHandle[],
    outputFormats: answer.outputFormats.map((format) => format.trim().toLowerCase()),
    ops: answer.ops,
    ...wordingPart(answer),
    ambiguity: answer.ambiguity,
    refusal: answer.refusal,
    ...libraryPart(answer),
    language: answer.language,
    ...(isSentence(reply) ? { reply } : {}),
    confidence,
  };
}

/** A model that left the field out has not said no, so a small question settles it later. */
function wordingPart({ action, changesWords, ops }: ModelFileAnswer): Partial<FileIntent> {
  if (!REWORDING_ACTIONS.has(action)) return {};
  // A new text would lose the page layout, so a small question settles these too.
  if (changesWords === true && ops.some((op) => FILE_WRITING_OPS.has(op.type))) {
    return { mayChangeWords: true };
  }
  if (changesWords === true) return { changesWords };
  return changesWords === false ? {} : { mayChangeWords: true };
}

function itemOf(intent: FileIntent, manifest: FileManifest): FileManifestItem | undefined {
  return manifest.items.find((item) => item.handle === intent.sources[0]);
}

/** "same" becomes the first source's own extension; aliases become the canonical name. */
function resolveOutputs(intent: FileIntent, manifest: FileManifest): FileIntent {
  const name = itemOf(intent, manifest)?.name ?? '';
  const own = resolveFileFormat(name.slice(name.lastIndexOf('.') + 1));
  const outputFormats = intent.outputFormats.flatMap((format) => {
    if (format !== FILE_FORMAT_SAME) return [formatNamed(format) ?? format];
    return own === null ? [] : [own];
  });
  return { ...intent, outputFormats: [...new Set(outputFormats)] };
}

/** "Trim it", "resize it": the operation is known, the number is not. */
function lacksValue(intent: FileIntent): boolean {
  return intent.ops.some(
    (op) =>
      (op.type === FileOpType.TRIM && op.startSec === undefined && op.endSec === undefined) ||
      (op.type === FileOpType.RESIZE && op.width === undefined && op.height === undefined),
  );
}

/** "Delete the power row" of the one file there is: nothing is compared, its words change. */
function withoutLoneCompare(intent: FileIntent): FileIntent {
  const isOneFile = intent.sources.length === 1 && intent.changesWords === true;
  return isOneFile
    ? { ...intent, ops: intent.ops.filter((op) => op.type !== FileOpType.COMPARE) }
    : intent;
}

/** The likely source needs no question; several or none do. */
function withSource(
  intent: FileIntent,
  manifest: FileManifest,
  previousTurnKind?: string,
): FileIntent {
  // One file cannot be merged or compared: the others of this message are meant too.
  const attached = attachedNow(manifest).map((item) => item.handle);
  const isOneOfSeveral =
    intent.sources.length === 1 &&
    attached.length > 1 &&
    attached.some((handle) => handle === intent.sources[0]) &&
    intent.ops.some((op) => FILE_JOINING_OPS.has(op.type));
  if (isOneOfSeveral) return { ...intent, sources: attached };
  if (intent.sources.length > 1) return { ...intent, sources: newestCopies(intent, manifest) };
  if (intent.sources.length > 0 || !FILE_NEEDS_SOURCE_ACTIONS.has(intent.action)) return intent;
  const sources = sourcesFor(intent, manifest, previousTurnKind);
  return sources === null
    ? ask(
        intent,
        FileMissing.SOURCE,
        manifest.items.slice(0, 4).map((item) => item.name),
      )
    : { ...intent, sources };
}

/** The one chat file a delete or a send can mean. A named file is looked up, never replaced. */
function storedSource(
  { action, library }: FileIntent,
  manifest: FileManifest,
  previousTurnKind?: string,
): FileManifestItem | undefined {
  const only = (items: readonly FileManifestItem[]): FileManifestItem | undefined =>
    items.length === 1 && items[0]?.handle.startsWith('LINK') === false ? items[0] : undefined;
  if (action === FileAction.DELETE_FILES) {
    return library === undefined ? only(manifest.items) : undefined;
  }
  if (library === undefined) {
    const likely = likelySource(manifest, previousTurnKind);
    const meant = typeof likely === 'string' ? newestVersion(manifest) : likely;
    return meant === undefined ? undefined : only([meant]);
  }
  const attached = attachedNow(manifest);
  const candidates = attached.length > 0 ? attached : manifest.items;
  const { kind, ...others } = library;
  const byKind = kind !== undefined && Object.keys(others).length === 0;
  return byKind ? only(candidates.filter((item) => item.family === kind)) : undefined;
}

/** "Find my pdf files" when the model left the type out: without it every file would be listed. */
export function withSearchKind(intent: FileIntent, message: string): FileIntent {
  const { action, library } = intent;
  const isListed = library?.kind !== undefined && FILE_LIBRARY_KINDS.has(library.kind);
  const [mention] = findFormatMentions(message);
  if (
    action !== FileAction.SEARCH_FILES ||
    isListed ||
    library?.name !== undefined ||
    mention === undefined
  ) {
    return intent;
  }
  const kind = FILE_FAMILY_BY_FORMAT.get(mention.format);
  const which =
    kind !== undefined && FILE_LIBRARY_KINDS.has(kind) ? { kind } : { name: `.${mention.format}` };
  const { kind: _, ...dates } = library ?? {};
  return { ...intent, library: { ...dates, ...which } };
}

/** Finding, deleting and sending stored files: no output format, and never a guessed file to delete. */
function gateLibrary(
  intent: FileIntent,
  manifest: FileManifest,
  previousTurnKind?: string,
): FileIntent {
  const plain: FileIntent = { ...intent, outputFormats: [], ops: [] };
  if (intent.action === FileAction.SEARCH_FILES) return { ...plain, sources: [] };
  // "Send it" about the line "Here is logo.png.": words are no stored file, so the file is looked up.
  const stored = intent.sources.filter((handle) => handle !== 'THREAD' && handle !== 'PASTE');
  if (stored.length > 0) return { ...plain, sources: stored };
  plain.sources = [];
  const source = storedSource(intent, manifest, previousTurnKind);
  if (source !== undefined) return { ...plain, sources: [source.handle] };
  return intent.library === undefined
    ? ask(
        plain,
        FileMissing.SOURCE,
        manifest.items.slice(0, 4).map((item) => item.name),
      )
    : plain;
}

/** A question already open is not asked again: take its likely answer, else just answer in chat. */
function neverTwice(intent: FileIntent, manifest: FileManifest): FileIntent {
  if (intent.action !== FileAction.ASK || manifest.pendingQuestion === undefined) {
    return intent;
  }
  const likely = formatNamed(intent.ambiguity?.choices[0] ?? '');
  const usable =
    intent.ambiguity?.missing === FileMissing.FORMAT &&
    likely !== null &&
    intent.sources.length > 0;
  return usable
    ? { ...intent, action: FileAction.CONVERT, outputFormats: [likely], ambiguity: null }
    : { ...intent, action: FileAction.ANSWER_ONLY, ambiguity: null };
}

/**
 * The deterministic gate after the model (intent.md 3.4). The model never decides what exists: an
 * unknown handle becomes a question, an unknown format a refusal by name, and a bytes action with no
 * format a question. Never a TXT default. Engine availability is the dispatcher's check.
 */
export function gateFileIntent(
  answer: ModelFileAnswer,
  confidence: number,
  manifest: FileManifest,
  limits: FileUnderstandingLimits,
  previousTurnKind?: string,
): FileIntent {
  const intent = withLikelyFile(baseIntent(answer, confidence), manifest, previousTurnKind);
  // A plain answer is never a refusal: a question about fraud is not fraud.
  if (confidence < limits.askConfidence || intent.action === FileAction.ANSWER_ONLY) {
    return { ...intent, action: FileAction.ANSWER_ONLY, ambiguity: null, refusal: null };
  }
  if (intent.refusal !== null) return refuse(intent, intent.refusal);
  if (!intent.sources.every((handle) => isKnownHandle(handle, manifest))) {
    return neverTwice(ask({ ...intent, sources: [] }, FileMissing.SOURCE), manifest);
  }
  if (FILE_LIBRARY_ACTIONS.has(intent.action)) {
    return neverTwice(gateLibrary(intent, manifest, previousTurnKind), manifest);
  }
  if (intent.ops.length > limits.maxOps) {
    return neverTwice(ask({ ...intent, ops: [] }, FileMissing.VALUE), manifest);
  }
  const sourced = withSource(intent, manifest, previousTurnKind);
  if (sourced.action === FileAction.ASK) return neverTwice(sourced, manifest);
  if (lacksValue(sourced)) return neverTwice(ask(sourced, FileMissing.VALUE), manifest);
  const resolved = resolveOutputs(withoutLoneCompare(sourced), manifest);
  if (resolved.outputFormats.some((format) => resolveFileFormat(format) === null)) {
    return refuse(resolved, FileRefusal.UNSUPPORTED);
  }
  if (resolved.action === FileAction.CONVERT && resolved.outputFormats.length === 0) {
    return neverTwice(ask(resolved, FileMissing.FORMAT), manifest);
  }
  return neverTwice(resolved, manifest);
}

function sameFormats(left: FileIntent, right: FileIntent): boolean {
  return left.outputFormats.join() === right.outputFormats.join();
}

function opTypes({ ops }: FileIntent): string {
  return ops.map((op) => op.type).join();
}

/** "First 2 seconds only" after "sound only": the same change, on the clip it was made from. */
function isOnOlderFile(gated: FileIntent, words: FileIntent): boolean {
  return (
    gated.action === FileAction.EDIT &&
    words.action === FileAction.EDIT &&
    opTypes(gated) === opTypes(words) &&
    gated.sources.every((handle) => handle.startsWith('FILE')) &&
    gated.sources.join() !== words.sources.join()
  );
}

/** "Sound only" with a video sent in the same message: the words are clear, whatever a model says. */
function isWorkOnAttached(words: FileIntent | null): boolean {
  return (
    words !== null &&
    FILE_NEEDS_SOURCE_ACTIONS.has(words.action) &&
    words.sources.length > 0 &&
    words.sources.every((handle) => handle.startsWith('ATT'))
  );
}

/** The same about a file sent or made earlier: "and json" after "excel" is no answer in chat either. */
export function isWorkOnFile(words: FileIntent | null): boolean {
  return (
    words !== null &&
    FILE_NEEDS_SOURCE_ACTIONS.has(words.action) &&
    words.sources.length > 0 &&
    words.sources.every((handle) => handle.startsWith('ATT') || handle.startsWith('FILE'))
  );
}

/**
 * A short request whose words alone say everything ("png pls" about the one photo) is never turned
 * into a question, a change without a change, or new content, because the model left a part out. A
 * complete answer of the model stands.
 */
export function settleWithWords(gated: FileIntent, words: FileIntent | null): FileIntent {
  if (words === null) return gated;
  // Words that say everything ask for no other change of the text.
  const { changesWords: _, mayChangeWords: __, ...plain } = gated;
  const isUnfinished = gated.action === FileAction.EDIT && gated.ops.length === 0;
  const isSwapped =
    gated.action === FileAction.CONVERT &&
    words.action === FileAction.EDIT &&
    sameFormats(gated, words) &&
    gated.sources.join() === words.sources.join();
  // "Word" about the PDF just sent: a new document would be written from memory, not converted.
  const lostTheSource =
    gated.action === FileAction.CREATE &&
    gated.sources.length === 0 &&
    words.sources.length > 0 &&
    sameFormats(gated, words);
  // "хочу это в ворде" holds no material of its own: the file would say only that sentence.
  // Nor is "sound only" with a video sent now about the last answer.
  const isWrongText =
    gated.sources.join() === 'PASTE'
      ? !words.sources.includes('PASTE')
      : gated.sources.join() === 'THREAD' && isWorkOnAttached(words);
  const tookTheRequest = isWrongText && sameFormats(gated, words);
  // "Zip them" with one of the two files named.
  const lostAFile =
    gated.sources.length > 0 &&
    words.sources.length > gated.sources.length &&
    gated.sources.every((handle) => words.sources.includes(handle)) &&
    sameFormats(gated, words);
  // "jpg pls" says a type and no address: the file is wanted here, in that type.
  const isNoDelivery =
    gated.action === FileAction.SEND_FILE &&
    words.action === FileAction.CONVERT &&
    words.outputFormats.length > 0;
  const isIgnored = gated.action === FileAction.ANSWER_ONLY && isWorkOnFile(words);
  const isMisread = [
    ...[isIgnored, isNoDelivery, isUnfinished, isSwapped, lostTheSource, tookTheRequest, lostAFile],
    isOnOlderFile(gated, words),
  ].some(Boolean);
  return gated.action === FileAction.ASK || isMisread
    ? {
        ...words,
        language: gated.language === FILE_UNKNOWN_LANGUAGE ? words.language : gated.language,
        confidence: gated.confidence,
      }
    : plain;
}

function familiesOf(intent: FileIntent): FileInputFamily[] {
  return intent.outputFormats.flatMap((output) => {
    const format = resolveFileFormat(output);
    const family = format === null ? undefined : FILE_FAMILY_BY_FORMAT.get(format);
    return family === undefined ? [] : [family];
  });
}

/** Sound made from words: the last answer, pasted text or nothing. A speech model says it. */
function isSpokenText(intent: FileIntent): boolean {
  const makes = intent.action === FileAction.CREATE || intent.action === FileAction.CONVERT;
  const families = familiesOf(intent);
  return (
    makes &&
    families.length > 0 &&
    families.every((family) => family === FileInputFamily.AUDIO) &&
    intent.sources.every((handle) => handle === 'THREAD' || handle === 'PASTE')
  );
}

/**
 * The `kind` old consumers read, derived from the gated intent. Exact byte operations are FILE so
 * they never reach a picture or video generator; generation keeps the classifier's own kind.
 */
export function kindForFileIntent(
  classified: TurnIntentKind,
  intent: FileIntent,
  manifest: FileManifest,
): TurnIntentKind {
  if (intent.action === FileAction.ASK || intent.action === FileAction.REFUSE) return 'TEXT';
  if (FILE_LIBRARY_ACTIONS.has(intent.action)) return 'TEXT';
  if (isSpokenText(intent)) return classified === 'AUDIO_MUSIC' ? classified : 'AUDIO_SPEECH';
  if (intent.action === FileAction.ANSWER_ONLY) {
    return classified === 'FILE' ? 'TEXT' : classified;
  }
  if (intent.action === FileAction.CREATE) {
    const generated = [FileInputFamily.IMAGE, FileInputFamily.AUDIO, FileInputFamily.VIDEO];
    const media = familiesOf(intent).some((family) => generated.includes(family));
    return media || intent.outputFormats.length === 0 ? classified : 'FILE';
  }
  const pixelRedraw =
    intent.action === FileAction.EDIT &&
    intent.ops.length === 0 &&
    itemOf(intent, manifest)?.family === FileInputFamily.IMAGE &&
    familiesOf(intent).every((family) => family === FileInputFamily.IMAGE);
  return pixelRedraw && classified === 'IMAGE_EDIT' ? classified : 'FILE';
}
