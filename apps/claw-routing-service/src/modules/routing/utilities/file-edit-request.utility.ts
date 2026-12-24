import {
  FileInputFamily,
  type FileIntent,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';
import {
  FILE_EDIT_ALLOWED,
  FILE_EDIT_ARABIC_SCRIPT,
  FILE_EDIT_ARTICLE,
  FILE_EDIT_MIN_NAME,
  FILE_EDIT_MINUTE_SEC,
  FILE_EDIT_MY_EMAIL,
  FILE_EDIT_THIS_BEFORE,
  FILE_EDIT_TURNS,
  FILE_PROGRAM_FILE_WORDS,
} from '../constants/file-edit-words.constants';
import { FILE_FAMILY_BY_FORMAT } from '../constants/file-terms.constants';
import type {
  FileEditEmail,
  FileEditRequest,
  FileEditToken,
  FileEditTokenKind,
  FileEditTokens,
} from '../types/file-edit-words.types';

function has(tokens: FileEditTokens, ...kinds: FileEditTokenKind[]): boolean {
  return tokens.some(({ kind }) => kinds.includes(kind));
}

function saysOnly(tokens: FileEditTokens, allowed: ReadonlySet<FileEditTokenKind>): boolean {
  return tokens.every(({ kind }) => allowed.has(kind));
}

/** "it", "this", "the photo", or a verb that carries one ("لفها"). */
function namesAnObject(tokens: FileEditTokens): boolean {
  return (
    tokens.some(({ object }) => object) ||
    has(tokens, 'it', 'this', 'file', 'image', 'video', 'format')
  );
}

function without(tokens: FileEditTokens, ...kinds: FileEditTokenKind[]): FileEditToken[] {
  return tokens.filter(({ kind }) => !kinds.includes(kind));
}

function edit(op: FileOp): FileEditRequest {
  return { kind: 'OPS', ops: [op] };
}

/** Cutting takes away ("cut the first 5 seconds"), unless it says what stays ("trim to", "only"). */
function takesAway(tokens: FileEditTokens): boolean {
  return has(tokens, 'remove') || (has(tokens, 'cut') && !has(tokens, 'only', 'to', 'keep'));
}

/** "audio only", "هات الصوت". To keep the sound is to change nothing. */
function readSound(tokens: FileEditTokens): FileEditRequest | null {
  const asks = has(tokens, 'only') || (has(tokens, 'get') && !has(tokens, 'keep'));
  return asks && has(tokens, 'sound') && saysOnly(tokens, FILE_EDIT_ALLOWED.sound)
    ? { kind: 'SOUND' }
    : null;
}

/** "first 10 seconds only", "شيل اول دقيقه". "Give me a minute first" is neither. */
function readTrim(tokens: FileEditTokens): FileEditRequest | null {
  if (!saysOnly(tokens, FILE_EDIT_ALLOWED.trim)) return null;
  const words = without(tokens, 'small', 'only', 'from');
  const at = words.findIndex(({ kind }) => kind === 'second' || kind === 'minute');
  const unit = at < 0 ? undefined : words.at(at);
  if (unit === undefined || has(words.slice(at + 1), 'second', 'minute', 'number')) return null;
  const before = words[at - 1];
  const count = before?.kind === 'number' ? (before.value ?? 1) : 1;
  const first = before?.kind === 'number' ? words[at - 2] : before;
  const isFirst =
    first?.kind === 'first' ||
    (unit.definite && before?.kind !== 'number' && words[at + 1]?.kind === 'first');
  if (!isFirst || count <= 0) return null;
  const seconds = count * (unit.kind === 'minute' ? FILE_EDIT_MINUTE_SEC : 1);
  return edit(
    takesAway(tokens)
      ? { type: FileOpType.TRIM, startSec: seconds }
      : { type: FileOpType.TRIM, startSec: 0, endSec: seconds },
  );
}

/** "2 to 5", "the first 3 pages", "page 4", "الصفحه الاولي". */
function pageRange(tokens: FileEditTokens): { from: number; to: number; isRange: boolean } | null {
  const words = without(tokens, 'small', 'only', 'from', 'file', 'format', 'this', 'it', 'into');
  const numbers = words.filter(({ kind }) => kind === 'number').map(({ value }) => value ?? 0);
  const [one, two, ...more] = numbers;
  if (more.length > 0 || numbers.some((value) => !Number.isInteger(value) || value < 1))
    return null;
  const at = words.findIndex(({ kind }) => kind === 'page');
  const next = words[at + 1];
  const before = words[at - 1];
  if (one !== undefined && two !== undefined) {
    const between = words.slice(
      words.findIndex(({ kind }) => kind === 'number') + 1,
      words.map(({ kind }) => kind).lastIndexOf('number'),
    );
    const isRange = has(between, 'to') && saysOnly(between, FILE_EDIT_ALLOWED.betweenPages);
    return isRange && two >= one ? { from: one, to: two, isRange } : null;
  }
  if (one === undefined) {
    const isFirst =
      // eslint-disable-next-line security/detect-object-injection -- an array read by a number
      before?.kind === 'first' || (words[at]?.definite === true && next?.kind === 'first');
    return isFirst ? { from: 1, to: 1, isRange: false } : null;
  }
  if (next?.kind === 'number' && !has(words, 'first'))
    return { from: one, to: one, isRange: false };
  const isFew = before?.kind === 'number' && words[at - 2]?.kind === 'first';
  return isFew ? { from: 1, to: one, isRange: one > 1 } : null;
}

/** "pages 2 to 5", "remove the first page". "Page 4" alone may be about what it says. */
function readPages(tokens: FileEditTokens): FileEditRequest | null {
  if (!has(tokens, 'page') || !saysOnly(tokens, FILE_EDIT_ALLOWED.pages)) return null;
  const range = pageRange(tokens);
  if (range === null) return null;
  const { from, to, isRange } = range;
  const drop = takesAway(tokens);
  if (!drop && !isRange && !has(tokens, 'only', 'keep')) return null;
  return edit({ type: FileOpType.PAGES, ranges: [{ from, to }], ...(drop ? { drop } : {}) });
}

/** "rotate right", "لفها يمين". "Turn right" is said to a driver: that verb needs an object. */
function readRotation(tokens: FileEditTokens): FileEditRequest | null {
  const turns = has(tokens, 'rotate') || (has(tokens, 'turn') && namesAnObject(tokens));
  if (!turns || !saysOnly(tokens, FILE_EDIT_ALLOWED.rotate)) return null;
  const sides = tokens.filter(({ kind }) => ['right', 'left', 'number'].includes(kind));
  const [side, ...more] = sides;
  if (side === undefined || more.length > 0) return null;
  const quarter = side.kind === 'right' ? 90 : 270;
  const degrees = side.kind === 'number' ? FILE_EDIT_TURNS.get(side.value ?? 0) : quarter;
  return degrees === undefined ? null : edit({ type: FileOpType.ROTATE, degrees });
}

function readMerge(tokens: FileEditTokens): FileEditRequest | null {
  const isMerge = has(tokens, 'merge') && saysOnly(tokens, FILE_EDIT_ALLOWED.merge);
  const counts = tokens.filter(({ kind }) => kind === 'number');
  return !isMerge || counts.length > 1
    ? null
    : { kind: 'MERGE', format: tokens.find(({ kind }) => kind === 'format')?.format ?? null };
}

/** "lock it", "put a password on this". A password nobody wants on anything is a chat about one. */
function readLock(tokens: FileEditTokens): FileEditRequest | null {
  const locks =
    has(tokens, 'lock') || (has(tokens, 'password') && has(tokens, 'close', 'put', 'make'));
  const isObject = namesAnObject(tokens) || (has(tokens, 'password') && has(tokens, 'on'));
  if (!locks || !isObject || !saysOnly(tokens, FILE_EDIT_ALLOWED.lock)) return null;
  const secret = tokens.find(({ kind }) => kind === 'secret')?.text ?? 'secret_1';
  const passwordRef = secret.toUpperCase();
  return {
    kind: 'LOCK',
    named: tokens.some(({ kind, text }) => kind === 'password' || text.includes('password')),
    ops: [{ type: FileOpType.PASSWORD, mode: FilePasswordMode.ADD, passwordRef }],
  };
}

/** "resize to 800", "make it 800px wide", "خليها 1080x1080". "Make it 800" may mean words. */
function readResize(tokens: FileEditTokens): FileEditRequest | null {
  if (!saysOnly(tokens, FILE_EDIT_ALLOWED.resize)) return null;
  const changes = has(tokens, 'make', 'keep', 'shrink', 'width', 'height');
  const isResize =
    has(tokens, 'resize') || (changes && has(tokens, 'size')) || (changes && has(tokens, 'pixels'));
  const [amount, ...more] = tokens.filter(({ kind }) => kind === 'number' || kind === 'size');
  if (!isResize || amount === undefined || more.length > 0) return null;
  if (amount.size !== undefined) return edit({ type: FileOpType.RESIZE, ...amount.size });
  const value = amount.value ?? 0;
  if (!Number.isInteger(value) || value < 1) return null;
  const isHeight = has(tokens, 'height') && !has(tokens, 'width');
  return edit({ type: FileOpType.RESIZE, ...(isHeight ? { height: value } : { width: value }) });
}

/** "send me this email", "ابعتلي الايميل ده": there "this" is the mail, not a file. */
function isAboutTheMail(tokens: FileEditTokens): boolean {
  const words = without(tokens, 'small');
  return words.some(({ kind, text }, index) => {
    const isAfter = !FILE_EDIT_THIS_BEFORE.test(text) && words[index - 1]?.kind === 'email';
    return kind === 'this' && (isAfter || words[index + 1]?.kind === 'email');
  });
}

/** "email it to me", "ابعته على ايميلي", "send my pdf to my email". */
function readEmail(tokens: FileEditTokens): FileEditRequest | null {
  if (!has(tokens, 'email') || !saysOnly(tokens, FILE_EDIT_ALLOWED.email)) return null;
  const isVerb = without(tokens, 'small', 'modal')[0]?.kind === 'email';
  const sends =
    has(tokens, 'send') ||
    (has(tokens, 'get') && has(tokens, 'on')) ||
    (isVerb && has(tokens, 'me', 'my'));
  const toMe = has(tokens, 'me', 'my') || tokens.some(({ text }) => FILE_EDIT_MY_EMAIL.test(text));
  const isToOthers = has(tokens, 'get') && has(tokens, 'send') && !toMe;
  if (!sends || isToOthers || !namesAnObject(tokens) || isAboutTheMail(tokens)) return null;
  const isMine = tokens.some(({ kind }, index) => {
    const beside = [tokens[index - 1]?.kind, tokens[index + 1]?.kind];
    return kind === 'my' && beside.some((near) => near === 'format' || near === 'file');
  });
  const media = (['image', 'video'] as const).find((kind) => has(tokens, kind)) ?? null;
  const isMyMedia = media !== null && has(tokens, 'my');
  const format = tokens.find(({ kind }) => kind === 'format')?.format ?? null;
  return { kind: 'EMAIL', mine: isMine || isMyMedia, format, media };
}

/** "العقد" as the user wrote it, without its article: a stored name need not have one. */
function writtenName(
  message: string,
  token: FileEditToken,
  asRead: (text: string) => string,
): string {
  const word = message.split(/[\s?؟!.,،]+/u).find((candidate) => asRead(candidate) === token.text);
  return (word ?? token.text).replace(FILE_EDIT_ARTICLE, '');
}

/**
 * "وين ملف العقد", "delete my rent file": one word that names a stored file. Program files are not
 * stored ones, and in English only "my" tells the two apart.
 */
export function readStoredFile(
  tokens: FileEditTokens,
  message: string,
  asRead: (text: string) => string,
): FileEditRequest | null {
  const words = without(tokens, 'small', 'question');
  const [verb, ...rest] = words;
  if (verb === undefined || (verb.kind !== 'where' && verb.kind !== 'remove')) return null;
  const names = rest.filter(({ kind }) => kind === 'unknown');
  const [name] = names;
  const isPlain = rest.every(({ kind }) => ['unknown', 'file', 'my'].includes(kind));
  const files = rest.filter(({ kind }) => kind === 'file').length;
  if (name === undefined || names.length > 1 || files !== 1 || !isPlain) return null;
  const at = rest.indexOf(name);
  // Arabic says the file first, English the name.
  const isArabicOrder = rest[at - 1]?.kind === 'file';
  const isEnglishOrder = rest[at - 1]?.kind === 'my' && rest[at + 1]?.kind === 'file';
  const isMixed =
    FILE_EDIT_ARABIC_SCRIPT.test(verb.text) !== FILE_EDIT_ARABIC_SCRIPT.test(name.text);
  const bare = name.text.replace(FILE_EDIT_ARTICLE, '');
  const isStored = !FILE_PROGRAM_FILE_WORDS.has(bare) && bare.length >= FILE_EDIT_MIN_NAME;
  if ((!isArabicOrder && !isEnglishOrder) || isMixed || !isStored) return null;
  return {
    kind: verb.kind === 'where' ? 'FIND' : 'DELETE',
    name: writtenName(message, name, asRead),
  };
}

/**
 * A short change every word of which is known. A question is not an order, unless it is "can you".
 */
export function readFileEdit(tokens: FileEditTokens): FileEditRequest | null {
  if (has(tokens, 'question') && !has(tokens, 'modal')) return null;
  const words = without(tokens, 'question', 'modal');
  const readers = [
    readSound,
    readTrim,
    readPages,
    readRotation,
    readMerge,
    readLock,
    readResize,
    readEmail,
  ];
  for (const read of readers) {
    const request = read(words);
    if (request !== null) return request;
  }
  return null;
}

/** How the file library names a kind; other types are found by their extension. */
export function libraryOf(request: FileEditEmail): FileIntent['library'] {
  const { format, media } = request;
  if (media !== null) {
    return { kind: media === 'image' ? FileInputFamily.IMAGE : FileInputFamily.VIDEO };
  }
  if (format === null) return undefined;
  const family = FILE_FAMILY_BY_FORMAT.get(format);
  const isKind =
    family !== undefined &&
    [
      FileInputFamily.PDF,
      FileInputFamily.IMAGE,
      FileInputFamily.AUDIO,
      FileInputFamily.VIDEO,
      FileInputFamily.ARCHIVE,
    ].includes(family);
  return isKind ? { kind: family } : { name: `.${format}` };
}
