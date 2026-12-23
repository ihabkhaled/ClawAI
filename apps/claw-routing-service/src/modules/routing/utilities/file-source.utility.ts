import {
  FileAction,
  FileFormat,
  FileInputFamily,
  type FileIntent,
  FileMissing,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  type FileSourceHandle,
} from '@claw/shared-types';
import { FILE_URL_IN_TEXT } from '../constants/file-fallback.constants';
import {
  FILE_BYTES_OPS,
  FILE_EARLIER_WORDS,
  FILE_JOINING_OPS,
  FILE_NEEDS_SOURCE_ACTIONS,
  HANDLE_THEN_NAME,
} from '../constants/file-intent-answer.constants';
import { FILE_AFTER_HOST } from '../constants/file-manifest.constants';
import { FILE_FAMILY_BY_FORMAT } from '../constants/file-terms.constants';
import { FILE_LATIN_TERM } from '../constants/file-text.constants';
import type { FileManifest, FileManifestItem } from '../types/file-understanding.types';
import { bareAddress } from './file-manifest.utility';
import { normalizeFileText } from './file-normalize.utility';

/** What the previous answer was when it left a file behind; the publisher lists that file as FILE1. */
const MADE_A_FILE: ReadonlySet<string> = new Set(['FILE', 'IMAGE', 'VIDEO', 'AUDIO']);

export function attachedNow(manifest: FileManifest): FileManifestItem[] {
  return manifest.items.filter((item) => item.handle.startsWith('ATT'));
}

function hostOf(address: string): string {
  return (bareAddress(address).split(FILE_AFTER_HOST).at(0) ?? '').toLowerCase();
}

/** The message holds an address the manifest does not list: only a model can judge that one. */
export function typesUnlistedLink(message: string, manifest: FileManifest): boolean {
  const listed = new Set(
    manifest.items
      .filter((item) => item.handle.startsWith('LINK'))
      .map((item) => hostOf(item.name)),
  );
  return (message.match(FILE_URL_IN_TEXT) ?? []).some((address) => !listed.has(hostOf(address)));
}

/**
 * The file a request means when it names none: what is attached now, else the file the last answer
 * made, else the only file or link of the chat.
 */
export function likelySource(
  manifest: FileManifest,
  previousTurnKind?: string,
): FileManifestItem | 'NONE' | 'SEVERAL' {
  const attached = attachedNow(manifest);
  const candidates = attached.length > 0 ? attached : manifest.items;
  if (candidates.length < 2) return candidates[0] ?? 'NONE';
  const made = attached.length === 0 && MADE_A_FILE.has(previousTurnKind ?? '');
  const newest = made ? candidates.find((item) => item.handle === 'FILE1') : undefined;
  return newest ?? 'SEVERAL';
}

function withoutExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** The newest file when all of them are one file in several types: "save it" after a csv became an xlsx. */
export function newestVersion({ items }: FileManifest): FileManifestItem | undefined {
  const names = new Set(items.map((item) => withoutExtension(item.name.toLowerCase())));
  const areFiles = items.every((item) => item.handle.startsWith('FILE'));
  return areFiles && names.size === 1 ? items[0] : undefined;
}

/** Work that uses every file of the message: a zip, a merge, or pictures laid out as one PDF. */
function bringsTogether(
  { action, ops, outputFormats }: Pick<FileIntent, 'action' | 'ops' | 'outputFormats'>,
  attached: readonly FileManifestItem[],
): boolean {
  const only = outputFormats.length === 1 ? outputFormats[0] : undefined;
  const intoPdf = only === FileFormat.PDF;
  // "Zip them with a password" is also read as a conversion to zip.
  const intoArchive =
    only !== undefined && FILE_FAMILY_BY_FORMAT.get(only) === FileInputFamily.ARCHIVE;
  return (
    action === FileAction.ARCHIVE ||
    intoArchive ||
    ops.some((op) => FILE_JOINING_OPS.has(op.type)) ||
    (intoPdf && attached.every((item) => item.family === FileInputFamily.IMAGE))
  );
}

/** The sources of a request that names none, or null when several could be meant. */
export function sourcesFor(
  intent: Pick<FileIntent, 'action' | 'ops' | 'outputFormats'>,
  manifest: FileManifest,
  previousTurnKind?: string,
): FileSourceHandle[] | null {
  const source = likelySource(manifest, previousTurnKind);
  if (source === 'NONE') {
    const isAnswer = intent.action === FileAction.CONVERT && previousTurnKind === 'TEXT';
    return isAnswer ? ['THREAD'] : null;
  }
  if (source !== 'SEVERAL') return [source.handle];
  const attached = attachedNow(manifest);
  return attached.length > 1 && bringsTogether(intent, attached)
    ? attached.map((item) => item.handle)
    : null;
}

/**
 * "Sound only" after a smaller copy of a clip: of earlier files with one name the newest is meant. So
 * is "sort by age" after the csv became an xlsx: a change goes on the last one, whatever its type,
 * also when it names one ("first 2 seconds only" with clip.mp4 and its clip.mp3 gave two files).
 * Work that needs several files keeps them all.
 */
export function newestCopies(
  { action, ops, sources }: FileIntent,
  { items }: FileManifest,
): FileSourceHandle[] {
  const needsAll = action === FileAction.ARCHIVE || ops.some((op) => FILE_JOINING_OPS.has(op.type));
  const isChange = action === FileAction.EDIT || ops.length > 0;
  const names = new Set<string>();
  return sources.filter((handle) => {
    const listed = items.find((item) => item.handle === handle)?.name;
    const name = listed !== undefined && isChange ? withoutExtension(listed) : listed;
    if (needsAll || name === undefined || !handle.startsWith('FILE')) return true;
    const isNew = !names.has(name);
    names.add(name);
    return isNew;
  });
}

/** "The previous one to word". Takes normalised text. */
function saysEarlier(text: string): boolean {
  const padded = ` ${text.replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, ' ')} `;
  return FILE_EARLIER_WORDS.map(normalizeFileText).some((word) =>
    padded.includes(FILE_LATIN_TERM.test(word) ? ` ${word} ` : word),
  );
}

/**
 * The listed file the model wrote: its handle, its name, both, or the name without its type. Of several
 * with one name the attached one is meant, then the newest; but a delete is never settled that way.
 */
function listedFile(
  written: string,
  { items }: FileManifest,
  action: FileAction,
): FileManifestItem | undefined {
  const text = written.trim().toLowerCase();
  const byHandle = (handle?: string): FileManifestItem | undefined =>
    items.find((item) => item.handle.toLowerCase() === handle);
  const named = items.filter((item) => item.name.toLowerCase() === text);
  if (action === FileAction.DELETE_FILES) {
    return byHandle(text) ?? (named.length === 1 ? named[0] : undefined);
  }
  const alike =
    named.length > 0
      ? named
      : items.filter((item) => withoutExtension(item.name.toLowerCase()) === text);
  const attached = alike.filter((item) => item.handle.startsWith('ATT'));
  const pool = attached.length > 0 ? attached : alike;
  const isOneName = new Set(pool.map((item) => item.name.toLowerCase())).size === 1;
  const isSure = pool.length === 1 || (attached.length === 0 && isOneName);
  return byHandle(text) ?? (isSure ? pool[0] : byHandle(HANDLE_THEN_NAME.exec(text)?.[1]));
}

/**
 * The files a short request means, as handles. A file sent with "add page numbers" is the file to
 * number, not the one the last answer made; and a word that is neither listed nor in the message was made
 * up, so it says only that a file is meant. Empty means: find the likely one.
 */
export function sourcesMeant(
  { action, sources }: { action: FileAction; sources: readonly string[] },
  message: string,
  manifest: FileManifest,
): string[] {
  const text = normalizeFileText(message);
  const attached = attachedNow(manifest);
  const read = sources.map((written) => ({
    written,
    item: listedFile(written, manifest, action),
  }));
  const isMadeUp = ({ written, item }: (typeof read)[number]): boolean => {
    const name = written.trim();
    return (
      item === undefined &&
      !['PASTE', 'THREAD'].includes(name) &&
      withoutExtension(name) === name &&
      (name === '' || !text.includes(normalizeFileText(name)))
    );
  };
  // A handle is easily mixed up; a whole file name is written on purpose.
  const isForgotten = ({ written, item }: (typeof read)[number]): boolean =>
    item?.handle.startsWith('FILE') === true &&
    written.trim().toUpperCase().startsWith(item.handle) &&
    (!text.includes(normalizeFileText(item.name)) ||
      attached.some((sent) => sent.name === item.name));
  const isWork = FILE_NEEDS_SOURCE_ACTIONS.has(action);
  const forgotNew = attached.length > 0 && !saysEarlier(text) && read.every(isForgotten);
  return isWork && (forgotNew || read.every(isMadeUp))
    ? []
    : read.map(({ written, item }) => item?.handle ?? written);
}

/** A new lock may go on a file made from the last answer; taking one off needs the locked file. */
function needsBytes(op: FileOp): boolean {
  return op.type === FileOpType.PASSWORD
    ? op.mode !== FilePasswordMode.ADD
    : FILE_BYTES_OPS.has(op.type);
}

/** Work on the "last answer" when that answer was a line such as "Here is archive.zip.". */
function tookTheReply(
  intent: FileIntent,
  likely: FileManifestItem,
  previousTurnKind?: string,
): boolean {
  if (intent.sources.join() !== 'THREAD' || intent.action === FileAction.DELETE_FILES) return false;
  // A clip may come with a summary in words, so only work on its bytes is surely about the clip.
  const hasWords =
    likely.family === FileInputFamily.VIDEO || likely.family === FileInputFamily.AUDIO;
  return intent.ops.some(needsBytes) || (previousTurnKind === 'FILE' && !hasWords);
}

/**
 * The model knew the work but not the file: it asked which one, or took the short reply of the last
 * turn for the material. When one file is likely, that file is meant. A change that names no type
 * keeps the type of the file, so that is no question either.
 */
export function withLikelyFile(
  intent: FileIntent,
  manifest: FileManifest,
  previousTurnKind?: string,
): FileIntent {
  const missing = intent.ambiguity?.missing;
  const likely = likelySource(manifest, previousTurnKind);
  const asks = intent.action === FileAction.ASK;
  if (likely === 'SEVERAL') {
    // "Which file?" about work that takes them all. Without a change it stays a question: the model
    // may have left out the password.
    const attached = attachedNow(manifest);
    const takesAll = asks && missing === FileMissing.SOURCE && intent.ops.length > 0;
    return takesAll && attached.length > 1 && bringsTogether(intent, attached)
      ? {
          ...intent,
          action: FileAction.EDIT,
          sources: attached.map((item) => item.handle),
          ambiguity: null,
        }
      : intent;
  }
  if (likely === 'NONE') return intent;
  const isKnown =
    missing === FileMissing.SOURCE ||
    missing === FileMissing.CONTENT ||
    (missing === FileMissing.FORMAT && intent.ops.length > 0);
  const isSettled = asks && isKnown && intent.ops.length + intent.outputFormats.length > 0;
  const fromReply = tookTheReply(intent, likely, previousTurnKind);
  if (!fromReply && !(isSettled && intent.sources.length === 0)) return intent;
  const sourced = { ...intent, sources: [likely.handle] };
  if (!isSettled) return sourced;
  const action = intent.ops.length > 0 ? FileAction.EDIT : FileAction.CONVERT;
  return { ...sourced, action, ambiguity: null };
}
