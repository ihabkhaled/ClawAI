import {
  FileAction,
  FileFormat,
  FileInputFamily,
  type FileIntent,
  FileOpType,
  type FileSourceHandle,
  findFileCapability,
} from '@claw/shared-types';
import { FILE_FALLBACK_CONFIDENCE, FILE_URL_IN_TEXT } from '../constants/file-fallback.constants';
import { FILE_FAMILY_BY_FORMAT } from '../constants/file-terms.constants';
import { FILE_LEXICONS } from '../constants/file-lexicon.constants';
import { FILE_UNKNOWN_LANGUAGE } from '../constants/file-text.constants';
import { FILE_INLINE_FORMATS, FILE_READABLE_FAMILIES } from '../constants/file-request.constants';
import type { FileEditTokens } from '../types/file-edit-words.types';
import type { FileBareRequest, FileReading } from '../types/file-lexicon.types';
import type {
  FileFallbackRequest,
  FileManifest,
  FileManifestItem,
  FileUnderstandingLimits,
} from '../types/file-understanding.types';
import { readBareRequest } from './file-bare-request.utility';
import { fromFileEdit, fromStoredFile, ownFormat } from './file-edit-intent.utility';
import { readFileEdit, readStoredFile } from './file-edit-request.utility';
import { languageOfEdit, readEditTokens } from './file-edit-words.utility';
import { languageOfWords } from './file-language.utility';
import { readTokens } from './file-lexicon.utility';
import {
  isFileMentionOnly,
  isNegatedFileRequest,
  isNeverAssumed,
  isPasted,
} from './file-mention.utility';
import { readNewContent } from './file-new-content.utility';
import { normalizeFileText, readsAsTyped, withoutCorrection } from './file-normalize.utility';
import { attachedNow, likelySource, sourcesFor, typesUnlistedLink } from './file-source.utility';
import { findFormatMentions } from './file-text.utility';

function countWords(text: string): number {
  return [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].filter(
    (segment) => segment.isWordLike,
  ).length;
}

/** The request without links and without the names of the files, so neither reads as a target. */
function requestText(message: string, manifest: FileManifest): string {
  let text = normalizeFileText(message.replaceAll(FILE_URL_IN_TEXT, ' '));
  for (const item of manifest.items) {
    const name = normalizeFileText(item.name);
    if (name.includes('.')) text = text.replaceAll(name, ' ');
  }
  return readsAsTyped(withoutCorrection(text.trim()));
}

function intentOf(action: FileAction, format: FileFormat, sources: FileSourceHandle[]): FileIntent {
  return {
    action,
    sources,
    outputFormats: [format],
    ops: [],
    ambiguity: null,
    refusal: null,
    language: FILE_UNKNOWN_LANGUAGE,
    confidence: FILE_FALLBACK_CONFIDENCE,
  };
}

/** "Smaller" about a file whose format the platform can compress. */
function smaller(item: FileManifestItem): FileIntent | null {
  const format = ownFormat(item);
  if (format === null || item.family === null) return null;
  const canShrink = findFileCapability({
    input: item.family,
    action: FileAction.EDIT,
    output: format,
    source: format,
    ops: [FileOpType.COMPRESS],
  });
  return canShrink === null
    ? null
    : {
        ...intentOf(FileAction.EDIT, format, [item.handle]),
        ops: [{ type: FileOpType.COMPRESS }],
      };
}

/** The words of a document can always be laid out as another one, whatever its own engine does. */
function isReadableAs(family: FileInputFamily, output: FileFormat): boolean {
  const input = FileInputFamily.TEXT;
  return (
    FILE_READABLE_FAMILIES.has(family) &&
    findFileCapability({ input, action: FileAction.CONVERT, output }) !== null
  );
}

function fromFile(item: FileManifestItem, format: FileFormat): FileIntent | null {
  const { family } = item;
  // A file in the format named is the file being talked about.
  if (family === null || ownFormat(item) === format) return null;
  // A link is fetched first; a file is converted first.
  const actions = item.handle.startsWith('LINK')
    ? [FileAction.FETCH, FileAction.CONVERT]
    : [FileAction.CONVERT, FileAction.ARCHIVE];
  const action = actions.find(
    (candidate) =>
      findFileCapability({ input: family, action: candidate, output: format }) !== null,
  );
  if (action !== undefined) return intentOf(action, format, [item.handle]);
  return isReadableAs(family, format) ? intentOf(FileAction.CONVERT, format, [item.handle]) : null;
}

/** The last answer as a file: laid out as it is, or written into slides. */
function fromAnswer(format: FileFormat): FileIntent | null {
  if (FILE_FAMILY_BY_FORMAT.get(format) === FileInputFamily.AUDIO) return null;
  const input = FileInputFamily.TEXT;
  const action = [FileAction.CONVERT, FileAction.CREATE].find(
    (candidate) => findFileCapability({ input, action: candidate, output: format }) !== null,
  );
  return action === undefined ? null : intentOf(action, format, ['THREAD']);
}

/** Several files came with the message: only a zip or one PDF of pictures takes them all. */
function fromSeveral(ask: FileBareRequest, manifest: FileManifest): FileIntent | null {
  if (ask.format === null) return null;
  const isZip = ask.format === FileFormat.ZIP;
  const intent = intentOf(isZip ? FileAction.ARCHIVE : FileAction.CONVERT, ask.format, []);
  const sources = sourcesFor(intent, manifest);
  return sources === null ? null : { ...intent, sources };
}

function fromBare(ask: FileBareRequest, request: FileFallbackRequest): FileIntent | null {
  const { manifest, previousTurnKind } = request;
  const answered = previousTurnKind === 'TEXT';
  const source = ask.needsAnswer && answered ? 'NONE' : likelySource(manifest, previousTurnKind);
  if (source === 'SEVERAL') return fromSeveral(ask, manifest);
  const { format } = ask;
  if (source !== 'NONE') {
    if (format === null) return smaller(source);
    // "json" long after the file, with an answer in between, may be about that answer.
    const attached = attachedNow(manifest).length > 0;
    if (ask.maybeNew && !attached) return null;
    const recent = !answered || attached;
    const unsure = ask.loose || (FILE_INLINE_FORMATS.has(format) && !ask.download);
    return recent || !unsure ? fromFile(source, format) : null;
  }
  const inline = format !== null && FILE_INLINE_FORMATS.has(format) && !ask.download;
  const unclear = format === null || ask.loose || ask.needsFile || inline;
  return unclear || !answered ? null : fromAnswer(format);
}

/** New content never comes from a file of this message, or from an address only a model can judge. */
function fromNothing(
  readings: readonly FileReading[],
  request: FileFallbackRequest,
): FileIntent | null {
  const { message, manifest, previousTurnKind } = request;
  if (attachedNow(manifest).length > 0 || message.search(FILE_URL_IN_TEXT) !== -1) return null;
  const hasContext = previousTurnKind !== undefined || manifest.items.length > 0;
  const formats = readings.flatMap((reading) => readNewContent(reading, hasContext) ?? []);
  const [format] = formats;
  if (format === undefined || formats.some((other) => other !== format)) return null;
  const creatable = findFileCapability({
    input: FileInputFamily.NONE,
    action: FileAction.CREATE,
    output: format,
  });
  return creatable === null ? null : intentOf(FileAction.CREATE, format, []);
}

/** "Of the video" when the file at hand is a sound, or another listed file by its name. */
function meansAnother(
  { action, sources }: FileIntent,
  tokens: FileEditTokens,
  { message, manifest }: FileFallbackRequest,
): boolean {
  const item = manifest.items.find(({ handle }) => handle === sources[0]);
  if (action !== FileAction.EDIT || sources.length !== 1 || item === undefined) return false;
  const text = normalizeFileText(message);
  const says = (kind: 'image' | 'video'): boolean => tokens.some((token) => token.kind === kind);
  return (
    (says('video') && item.family !== FileInputFamily.VIDEO) ||
    (says('image') && item.family !== FileInputFamily.IMAGE) ||
    manifest.items.some(({ name }) => name !== item.name && text.includes(normalizeFileText(name)))
  );
}

/**
 * "First 10 seconds only", "لفها يمين", "email it to me" about the file just sent or just made, and
 * "where is my contract file" about a stored one. Every word is known, or it is chat.
 */
function fromEdit(text: string, request: FileFallbackRequest): FileIntent | null {
  const { message, manifest, previousTurnKind } = request;
  const tokens = readEditTokens(text);
  const stored = readStoredFile(tokens, message, normalizeFileText);
  const asked = stored ?? readFileEdit(tokens);
  if (asked === null) return null;
  const intent =
    stored === null
      ? fromFileEdit(asked, manifest, previousTurnKind)
      : fromStoredFile(asked, manifest);
  return intent === null || meansAnother(intent, tokens, request)
    ? null
    : { ...intent, language: languageOfEdit(tokens) };
}

/**
 * No model answered (intent.md 3.5), so words decide, one language at a time:
 * - a short change of the file just sent or just made ("rotate right"), or a stored file by its name;
 * - every word is known and none is a subject ("png please", "صغرها"): the one possible file, or the
 *   last answer, is converted;
 * - a request for a document with a subject of its own ("make a pdf about sleep") is new content;
 * - anything else, code included, is plain chat. Never guesses, never refuses, never fetches a bare
 *   link.
 */
function readRequest(
  request: FileFallbackRequest,
  limits: FileUnderstandingLimits,
): FileIntent | null {
  const { message, manifest } = request;
  if (!limits.enabled || message.length > limits.fallbackMaxChars) return null;
  const text = requestText(message, manifest);
  if (isPasted(text) || isNegatedFileRequest(text)) return null;
  const words = countWords(text);
  const isShort = words <= limits.fallbackMaxWords && !typesUnlistedLink(message, manifest);
  const edit = isShort ? fromEdit(text, request) : null;
  if (edit !== null) return edit;
  if (isNeverAssumed(text) || isFileMentionOnly(text)) return null;
  const mentions = findFormatMentions(text);
  const readings = FILE_LEXICONS.map((lexicon) => readTokens(text, mentions, lexicon));
  const bare = readings.flatMap((reading) => readBareRequest(reading) ?? []).at(0);
  if (bare !== undefined) {
    if (!isShort) return null;
    // "I need an excel for the salaries" starts a chat: nothing is there it could be made from.
    const isFirst = request.previousTurnKind === undefined && manifest.items.length === 0;
    return isFirst ? fromNothing(readings, request) : fromBare(bare, request);
  }
  return words > limits.fallbackMaxCreateWords ? null : fromNothing(readings, request);
}

/** What the words ask for, answered in the language they are in. */
export function fallbackFileIntent(
  request: FileFallbackRequest,
  limits: FileUnderstandingLimits,
): FileIntent | null {
  const intent = readRequest(request, limits);
  return intent === null || intent.language !== FILE_UNKNOWN_LANGUAGE
    ? intent
    : { ...intent, language: languageOfWords(request.message) };
}
