import { z } from 'zod';
import {
  FileAction,
  FileDestination,
  FileFilterComparator,
  FileInputFamily,
  FileMissing,
  FileOpType,
  FilePasswordMode,
  FileQuality,
  FileRefusal,
  FileResizeFit,
} from '@claw/shared-types';

// invariant(security): shape bounds on a model's answer; the admin limit on operations is applied after parsing
const MAX_LIST = 200;
// invariant(security): largest number any operation may carry before an engine applies its own limit
const MAX_NUMBER = 10_000_000_000;

// invariant(security): a format is a short name ("Excel spreadsheet"), not a sentence
const MAX_FORMAT_NAME = 40;

// invariant(security): a source is a handle, or the name of a listed file written in its place
const MAX_FILE_NAME = 255;

const count = z
  .number()
  .int()
  .min(1)
  .max(MAX_LIST * MAX_LIST);
const amount = z.number().min(0).max(MAX_NUMBER);
const positions = z.array(count).min(1).max(MAX_LIST);
const ranges = z
  .array(z.strictObject({ from: count, to: count }).refine((range) => range.to >= range.from))
  .min(1)
  .max(MAX_LIST);
const languageTag = z
  .string()
  .max(20)
  .refine((tag) => {
    const [primary = '', ...rest] = tag.split('-');
    const isPart = (part: string, min: number): boolean =>
      part.length >= min && part.length <= 8 && /^[a-z0-9]+$/iu.test(part);
    return isPart(primary, 2) && primary.length <= 3 && rest.every((part) => isPart(part, 2));
  });

/** Runtime schema of `FileOp`: numbers, enums and server handles only. Extra keys are refused. */
export const fileOpSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal(FileOpType.PAGES), ranges, drop: z.boolean().optional() }),
  z.strictObject({ type: z.literal(FileOpType.REORDER), order: positions }),
  z.strictObject({
    type: z.literal(FileOpType.SPLIT),
    every: count.optional(),
    byColumn: count.optional(),
  }),
  z.strictObject({
    type: z.literal(FileOpType.ROTATE),
    degrees: z.union([z.literal(90), z.literal(180), z.literal(270)]),
    ranges: ranges.optional(),
  }),
  z.strictObject({ type: z.literal(FileOpType.MERGE), order: positions.optional() }),
  z.strictObject({
    type: z.literal(FileOpType.TRIM),
    startSec: amount.optional(),
    endSec: amount.optional(),
  }),
  z.strictObject({
    type: z.literal(FileOpType.RESIZE),
    width: count.optional(),
    height: count.optional(),
    fit: z.enum(FileResizeFit).optional(),
  }),
  z.strictObject({
    type: z.literal(FileOpType.CROP),
    x: amount,
    y: amount,
    width: count,
    height: count,
  }),
  z.strictObject({
    type: z.literal(FileOpType.COMPRESS),
    targetBytes: amount.optional(),
    quality: z.enum(FileQuality).optional(),
  }),
  z.strictObject({ type: z.literal(FileOpType.VOLUME), gainDb: z.number().min(-60).max(60) }),
  z.strictObject({ type: z.literal(FileOpType.SPEED), factor: z.number().min(0.1).max(10) }),
  z.strictObject({ type: z.literal(FileOpType.MUTE) }),
  z.strictObject({
    type: z.literal(FileOpType.FRAMES),
    atSec: amount.optional(),
    everySec: amount.optional(),
  }),
  z.strictObject({ type: z.literal(FileOpType.ENTRIES), include: positions }),
  z.strictObject({ type: z.literal(FileOpType.COLUMNS), keep: positions }),
  z.strictObject({ type: z.literal(FileOpType.SHEETS), keep: positions }),
  z.strictObject({
    type: z.literal(FileOpType.FILTER),
    column: count,
    comparator: z.enum(FileFilterComparator),
    value: z.union([z.string().max(MAX_LIST), z.number()]),
  }),
  z.strictObject({
    type: z.literal(FileOpType.SORT),
    column: count,
    descending: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal(FileOpType.DEDUPE), columns: positions.optional() }),
  z.strictObject({ type: z.literal(FileOpType.TRANSLATE), targetLanguage: languageTag }),
  z.strictObject({ type: z.literal(FileOpType.COMPARE) }),
  z.strictObject({ type: z.literal(FileOpType.MAIL_MERGE) }),
  z.strictObject({
    type: z.literal(FileOpType.PASSWORD),
    mode: z.enum(FilePasswordMode),
    passwordRef: z.string().regex(/^SECRET_\d{1,3}$/u),
  }),
  z.strictObject({ type: z.literal(FileOpType.METADATA), keep: z.boolean() }),
  z.strictObject({ type: z.literal(FileOpType.PAGE_NUMBERS), start: count.optional() }),
  z.strictObject({
    type: z.literal(FileOpType.WATERMARK),
    text: z.string().trim().min(1).max(MAX_LIST),
  }),
]);

// invariant(wire): ISO calendar date, the only date shape file-service searches by
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** A file library question. A part the model got wrong is dropped, never guessed. */
const librarySchema = z
  .object({
    name: z.string().max(MAX_LIST).optional().catch(undefined),
    kind: z.enum(FileInputFamily).optional().catch(undefined),
    createdAfter: z.string().regex(ISO_DATE).optional().catch(undefined),
    createdBefore: z.string().regex(ISO_DATE).optional().catch(undefined),
  })
  .nullable()
  .optional()
  .catch(null);

/** An ambiguity that names nothing missing is none. */
const ambiguitySchema = z.preprocess(
  (value) => (typeof value === 'object' && value !== null && !('missing' in value) ? null : value),
  z
    .strictObject({
      missing: z.enum(FileMissing),
      choices: z.array(z.string().max(80)).max(4).default([]),
    })
    .nullable()
    .default(null),
);

/** Other words models write for "answer in the chat". */
const CHAT_ACTIONS: ReadonlySet<string> = new Set(['none', 'chat', 'answer', 'text', 'reply']);

/** "CONVERT" and "Send File" are the action they say. */
export function actionNamed(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const name = value
    .trim()
    .toLowerCase()
    .replaceAll(/[\s-]+/gu, '_');
  return CHAT_ACTIONS.has(name) ? FileAction.ANSWER_ONLY : name;
}

const NOT_REFUSED: ReadonlySet<string> = new Set(['', 'null', 'none', 'no', 'false']);

const REMARK_KEYS: ReadonlySet<string> = new Set([
  'reason',
  'reasoning',
  'explanation',
  'comment',
  'note',
  'notes',
  'summary',
  'confidence',
  'filename',
  'title',
  // Copied from the answer around it, where they are read.
  'fileFormat',
  'intent',
]);

function withoutRemarks(value: unknown): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter(([key]) => !REMARK_KEYS.has(key)))
    : value;
}

/** "No refusal" written as a word. Any other unknown word still fails: it may be a real refusal. */
function notRefused(value: unknown): unknown {
  return typeof value === 'string' && NOT_REFUSED.has(value.trim().toLowerCase()) ? null : value;
}

/** One name where a list belongs is a list of one. */
function listOf(value: unknown): unknown {
  return typeof value === 'string' ? [value] : value;
}

/** Work on a table that names a column by a number. */
const TABLE_OPS: ReadonlySet<unknown> = new Set([
  FileOpType.SORT,
  FileOpType.FILTER,
  FileOpType.COLUMNS,
  FileOpType.DEDUPE,
]);

/**
 * "Sort by age": the model sees no table, so it writes the name where a number belongs. That is a
 * change of the content, which chat plans with the table open.
 */
function namedColumns(value: unknown): unknown {
  const ops = (value as { ops?: unknown } | null)?.ops;
  if (!Array.isArray(ops)) return value;
  const usable = ops.filter(
    (op: unknown) =>
      !TABLE_OPS.has((op as { type?: unknown } | null)?.type) || fileOpSchema.safeParse(op).success,
  );
  return usable.length === ops.length
    ? value
    : { ...(value as object), ops: usable, changesWords: true };
}

const ACTIONS: ReadonlySet<unknown> = new Set(Object.values(FileAction));
const OPERATIONS: ReadonlySet<unknown> = new Set(Object.values(FileOpType));

/**
 * "Sort by name" answered with the action "sort", or with work to do and no action: both are an edit.
 * A refusal, or an action nobody knows with nothing to do, is left as it is and fails.
 */
function workedOutAction(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const answer = value as { action?: unknown; ops?: unknown; changesWords?: unknown };
  const action = actionNamed(answer.action);
  const isOperation = OPERATIONS.has(action);
  const hasWork =
    answer.changesWords === true || (Array.isArray(answer.ops) && answer.ops.length > 0);
  if (ACTIONS.has(action) || !(isOperation || (action === undefined && hasWork))) return value;
  return {
    ...answer,
    action: FileAction.EDIT,
    ...((TABLE_OPS.has(action) || !hasWork) && { changesWords: true }),
  };
}

/**
 * The `file` object of a classifier answer: the model's part of `FileIntent`. Remarks it adds are left
 * out; any other key nobody knows is refused, because it may say where to look or what to change.
 */
export const fileIntentAnswerSchema = z.preprocess(
  (value) => namedColumns(workedOutAction(withoutRemarks(value))),
  z.strictObject({
    action: z.preprocess(actionNamed, z.enum(FileAction)),
    sources: z.preprocess(listOf, z.array(z.string().max(MAX_FILE_NAME)).max(MAX_LIST).default([])),
    outputFormats: z.preprocess(
      listOf,
      z.array(z.string().max(MAX_FORMAT_NAME)).max(8).default([]),
    ),
    ops: z.array(fileOpSchema).max(MAX_LIST).default([]),
    changesWords: z.boolean().nullable().optional().catch(null),
    ambiguity: ambiguitySchema.catch(null),
    refusal: z.preprocess(notRefused, z.enum(FileRefusal).nullable().default(null)),
    library: librarySchema,
    destination: z.enum(FileDestination).nullable().optional().catch(null),
    language: languageTag.catch('und'),
    reply: z.string().max(2_000).optional().catch(undefined),
  }),
);

// invariant(wire): the contract's reply to an ask or refusal is one short sentence
export const FILE_INTENT_MAX_REPLY = 300;

/** Appended to the classifier instruction when the publisher sends a file manifest. */
export const TURN_INTENT_FILE_INSTRUCTION = [
  'FILE WORK. Also add a "file" object. Users type very little ("png please", "pdf", "smaller", "صغرها", "هاتها mp3"):',
  'work out the whole request from the message, FILES_AND_LINKS, PENDING_QUESTION and the previous turn. A missing word like "file" or "convert" never matters.',
  'file = {"action":A,"sources":[handles],"outputFormats":[extensions or "same"],"ops":[...],"changesWords":true|false,"ambiguity":null|{"missing":"source|format|content|value","choices":[up to 4, likeliest first]},"refusal":null|"unsupported|protected_content|fraud|credential_harvest|unsafe","library":null|{"name":text,"kind":"image|audio|video|pdf|archive","createdAfter":"YYYY-MM-DD","createdBefore":"YYYY-MM-DD"},"destination":null|"EMAIL"|"DRIVE","language":"BCP-47 of the request","reply":"only for ask or refuse, short, in that language"}',
  'A: answer_only (chat answer; reading, questions, complaints about wording, mentions of files), create (a model writes new content), convert (same content, other format), edit (change content or pixels: trim, resize, compress, merge, lock, sort, translate the whole document), fetch [a link’s file, audio or video], archive (zip or unzip), search_files (find or list the user’s own stored files), delete_files (remove stored files), send_file (send a file to the user’s own email or Drive), ask, refuse.',
  'Sources: only the handles listed, or PASTE (text in this message) or THREAD (the last answer). Order: named > described ("the second one") > attached now > pending question > newest in the chat > THREAD.',
  'Choose a sensible default and do not ask when one reading is clearly likelier. Never ask twice. Never invent a format: name what the user asked for, even if it looks unusual.',
  'Ask for a "value" only when the message names nothing to change. Saying what is wrong, missing or to be added in a file, made here or attached ("the total row is missing, recreate it"), is edit with changesWords.',
  'PENDING_QUESTION is what the assistant asked and the request it was about: a short answer to it completes that request.',
  'Audio or video of a linked video is fetch or convert, not a refusal.',
  'Comparing two files is edit with op compare and both handles, never for a change of one file; letters or certificates from a template and a table is create with op mail_merge and both handles; pictures into one video is create "mp4" with the picture handles; a photo of a table to a sheet is convert "xlsx".',
  'A QR code, chart, flowchart or diagram is "intent":"FILE" with create "png" ("svg" when a vector is asked), never a painted picture; its data may be a listed CSV.',
  'ops items: {"type":"trim","startSec":n,"endSec":n}, {"type":"resize","width":n,"height":n}, {"type":"crop","x":n,"y":n,"width":n,"height":n}, {"type":"compress","targetBytes":n}, {"type":"pages","ranges":[{"from":n,"to":n}],"drop":true to remove them}, {"type":"split","every":n}, {"type":"reorder","order":[n]}, {"type":"rotate","degrees":90}, {"type":"merge"}, {"type":"mute"}, {"type":"volume","gainDb":n}, {"type":"speed","factor":n}, {"type":"frames","atSec":n}, {"type":"columns","keep":[n]}, {"type":"sheets","keep":[n]}, {"type":"entries","include":[n]}, {"type":"filter","column":n,"comparator":"eq|ne|gt|lt|contains","value":v}, {"type":"sort","column":n,"descending":true}, {"type":"dedupe"}, {"type":"translate","targetLanguage":"fr"}, {"type":"compare"}, {"type":"mail_merge"}, {"type":"password","mode":"add|remove","passwordRef":"SECRET_1"}, {"type":"metadata","keep":false}, {"type":"page_numbers","start":n}, {"type":"watermark","text":"the user’s words"}; [] when none. Columns, sheets, entries and pages count from 1. Leave out a value the user did not give; never write null for it.',
  'changesWords is true when an edit, convert or pack also changes what the file says or how its text looks: a title, a number, a cell, a paragraph, bold, a row, line or column added or removed ("fix the title and lock it", "غير السعر وابعته pdf", "add eggs and zip it", "remove the coffee line", "شيل عمود مارس"). No operation covers that, so it is said here, beside every other operation asked for. Page numbers, a watermark and a password are operations, never changesWords.',
  'Crop to a shape with no size given is a resize that fills it: a square picture {"type":"resize","width":1080,"height":1080,"fit":"cover"}, a square video 720 by 720, 16:9 is 1280 by 720, 9:16 is 720 by 1280.',
  'A new value stated for something a document or table just attached would hold ("tenant is Ali", "rent 450", "omar is 28", "السعر 500") is an edit with changesWords: people attach a file to have it changed. A question ("is omar 28?", "average age?"), an opinion, a greeting or a remark about the file itself ("this is my cv", "the rent is too high") is answer_only.',
  'Sort, filter and columns by a column name: leave the operation out and say changesWords, the table is read later.',
  'Passwords in the message are replaced by SECRET_1, SECRET_2: use that name, never ask what it stands for.',
  'A request to convert, edit, fetch or archive a listed file is "intent":"FILE", even though it works on an attachment.',
].join('\n');

// invariant(security): how deep a model's own JSON is walked before the schema judges it
export const FILE_ANSWER_MAX_DEPTH = 6;
/**
 * Lists of handles, formats and choices end here. Deeper ones are positions, where a gap changes the
 * meaning.
 */
// invariant(wire): the depth of `ambiguity.choices`, the deepest list of names in the answer
export const FILE_ANSWER_NAME_DEPTH = 2;

/** Actions that work on bytes that already exist. */
/** A spreadsheet formula the user wrote out, "=SUM(B2:B5)": the change is stated. */
export const STATED_FORMULA = /=\s*[A-Z]{2,12}\(/u;

export const FILE_NEEDS_SOURCE_ACTIONS: ReadonlySet<FileAction> = new Set([
  FileAction.CONVERT,
  FileAction.EDIT,
  FileAction.FETCH,
  FileAction.ARCHIVE,
]);

/** "ATT1 (report.pdf)": a handle with the name written after it. */
export const HANDLE_THEN_NAME = /^((?:att|file|link)\d{1,3})[\s:(,–-]/u;

/** Words that point at a file from before this message. Latin ones match whole words only. */
export const FILE_EARLIER_WORDS: readonly string[] = [
  ...['previous', 'earlier', 'older', 'old', 'prior', 'el fat', 'elli fat'],
  ...['السابق', 'السابقة', 'القديم', 'القديمة', 'اللي فات', 'اللي قبل', 'قبلي', 'پچھل', 'پرانی'],
  ...['précédent', 'précédente', 'ancien', 'ancienne', 'anterior', 'viejo', 'vieja', 'antigo'],
  ...[
    'antiga',
    'antiguo',
    'antigua',
    'precedente',
    'vecchio',
    'vecchia',
    'vorherige',
    'vorherigen',
  ],
  ...[
    'vorige',
    'vorigen',
    'alte',
    'alten',
    'vorig',
    'oude',
    'eerdere',
    'förra',
    'forrige',
    'gamla',
  ],
  ...['poprzedni', 'poprzednia', 'stary', 'önceki', 'eski', 'sebelumnya', 'lama', 'trước', 'cũ'],
  ...['предыдущ', 'прошл', 'старый', 'старую', 'попередн', 'προηγούμεν', 'παλιό', 'קודם', 'הישן'],
  ...['قبلی', 'قدیمی', 'पिछल', 'पुरान', 'আগের', 'ก่อนหน้า', 'เก่า'],
  ...['之前', '上一个', '上一個', '上个', '旧', '舊', '前の', '以前', '이전', '예전'],
];

/** They write on the page, so models often call them a change of the words as well. */
export const FILE_WRITING_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.PAGE_NUMBERS,
  FileOpType.WATERMARK,
]);

/** Actions on a file whose own words can change on the way. */
export const REWORDING_ACTIONS: ReadonlySet<FileAction> = new Set([
  FileAction.CONVERT,
  FileAction.EDIT,
  FileAction.ARCHIVE,
]);

/** Operations that use several files at once. */
export const FILE_JOINING_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.MERGE,
  FileOpType.COMPARE,
  FileOpType.MAIL_MERGE,
]);

/** Work on the bytes of a file. The words of an answer have no lock, length, pages or frame. */
export const FILE_BYTES_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.PAGES,
  FileOpType.REORDER,
  FileOpType.SPLIT,
  FileOpType.ROTATE,
  FileOpType.TRIM,
  FileOpType.RESIZE,
  FileOpType.CROP,
  FileOpType.COMPRESS,
  FileOpType.VOLUME,
  FileOpType.SPEED,
  FileOpType.MUTE,
  FileOpType.FRAMES,
  FileOpType.ENTRIES,
]);

/** Actions on the user's stored files. They make no new file, so no writer or generator runs. */
export const FILE_LIBRARY_ACTIONS: ReadonlySet<FileAction> = new Set([
  FileAction.SEARCH_FILES,
  FileAction.DELETE_FILES,
  FileAction.SEND_FILE,
]);
/** Some models copy the description of the field instead of writing the sentence. */
export const FILE_REPLY_COPIED = 'only for ask or refuse';

/** What file-service can filter stored files by; any other type is found by its extension. */
export const FILE_LIBRARY_KINDS: ReadonlySet<FileInputFamily> = new Set([
  FileInputFamily.IMAGE,
  FileInputFamily.AUDIO,
  FileInputFamily.VIDEO,
  FileInputFamily.PDF,
  FileInputFamily.ARCHIVE,
]);
export const FILE_REPLY_LINK = /(?:https?:\/\/|www\.)\S+/giu;

/** A file of rows and cells: no watermark goes on it. */
export const TABLE_FILE_NAME = /\.(?:xlsx|csv|tsv|ods|json|xml|yaml|yml)$/iu;
/** How people write "watermark" or "stamp", whatever the language; "water" alone is none of them. */
export const WATERMARK_WORDS =
  /water[\s-]?mark|stamp|wasserzeichen|filigran|marca[\s-]?(?:de |d['’])[aá]gua|watermerk|vattenst|vandm[aæ]rk|vannmerk|vesileima|znak\S* wodn|vodoznak|vodotisk|водян|υδατογρ|مائي|مايي|واترمارك|ختم|סימן מים|水印|浮水印|透かし|워터마크|वॉटरमार्क|ลายน้ำ|tanda air|thủy vân/iu;
