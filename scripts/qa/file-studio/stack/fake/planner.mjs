// The scripted reader of a chat turn: what routing-service gets where a real model would answer.
//
// It answers in three steps and says which one it used, because they prove different things:
//   scripted  a tester gave the plan for this exact message (chat.mjs --plan)
//   case      tools/file-cases holds this message with the same kind of input: the expected plan is handed back
//   rules     the words below
// None of them measures how well a real model understands a request.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FORMATS = [
  ['tar.gz', /tar\.gz|tgz/iu],
  ['pptx', /pptx?|power ?point|slides?|deck|presentation|بوربوينت|باوربوينت|عرض تقديمي|شرائح|سلايد/iu],
  ['xlsx', /xlsx?|excel|spread ?sheet|sheet|workbook|[إا]كسيل|[إا]كسل|جدول بيانات|شيت/iu],
  ['docx', /docx?|(?:ms |microsoft )?word|وورد|ورد/iu],
  ['json', /json|جيسون/iu],
  ['parquet', /parquet/iu],
  ['yaml', /ya?ml/iu],
  ['toml', /toml/iu],
  ['xml', /xml/iu],
  ['tsv', /tsv/iu],
  ['csv', /csv|سي ?اس ?في/iu],
  ['epub', /epub|e-?book|كتاب [إا]لكتروني/iu],
  ['odt', /odt/iu],
  ['ods', /ods/iu],
  ['odp', /odp/iu],
  ['rtf', /rtf/iu],
  ['ics', /ics|calendar file|ملف تقويم/iu],
  ['vcf', /vcf|vcard|contact card/iu],
  ['srt', /srt|subtitles?|ترجمة مصاحبة/iu],
  ['vtt', /vtt/iu],
  ['ipynb', /ipynb|notebook/iu],
  ['tex', /tex|latex/iu],
  ['stl', /stl/iu],
  ['png', /png|بي ?ان ?جي/iu],
  ['jpg', /jpe?g|جي ?بي ?جي/iu],
  ['webp', /webp/iu],
  ['svg', /svg/iu],
  ['gif', /gif|جيف/iu],
  ['ico', /ico/iu],
  ['tiff', /tiff?/iu],
  ['bmp', /bmp/iu],
  ['mp3', /mp3|[إا]م ?بي ?(?:3|٣|ثري)/iu],
  ['wav', /wav/iu],
  ['m4a', /m4a/iu],
  ['ogg', /ogg/iu],
  ['opus', /opus/iu],
  ['flac', /flac/iu],
  ['mp4', /mp4/iu],
  ['webm', /webm/iu],
  ['mov', /mov/iu],
  ['mkv', /mkv/iu],
  ['7z', /7z(?:ip)?/iu],
  ['zip', /zip|مضغوط|زيب/iu],
  ['tar', /tar/iu],
  ['html', /html|web ?page|صفحة ويب/iu],
  ['md', /markdown|md|ماركداون/iu],
  ['txt', /txt|text file|ملف نصي/iu],
  ['pdf', /pdf|بي ?دي ?[إا]ف/iu],
].map(([format, words]) => [format, new RegExp(`(?<![\\p{L}\\p{N}])(?:ال|بال|لل|ل|ك|ب)?(?:${words.source})(?![\\p{L}\\p{N}])`, 'giu')]);

const FAMILIES = new Map(
  Object.entries({
    image: 'png jpg jpeg webp gif svg ico heic heif tiff tif bmp avif',
    audio: 'mp3 wav m4a ogg opus flac aac weba',
    video: 'mp4 webm mov mkv avi m4v',
    archive: 'zip 7z tar gz rar tar.gz tgz',
    data: 'csv tsv json yaml yml xml toml parquet sql',
  }).flatMap(([family, names]) => names.split(' ').map((name) => [name, family])),
);

const LANGUAGES = [
  ['ar', /arabic|عربي|العربية|للعربي/iu],
  ['en', /english|انجليزي|إنجليزي|الإنجليزية/iu],
  ['fr', /french|français|فرنسي|الفرنسية/iu],
  ['de', /german|deutsch|ألماني|الألمانية/iu],
  ['es', /spanish|español|[إا]سباني|الإسبانية/iu],
  ['tr', /turkish|türkçe|تركي|التركية/iu],
];

const normal = (text) => text.normalize('NFKC').trim().toLowerCase().replaceAll(/\s+/gu, ' ');
const isArabic = (text) => /\p{Script=Arabic}/u.test(text);
const digits = (text) =>
  text.replaceAll(/[\u0660-\u0669]/gu, (digit) => String(digit.codePointAt(0) - 0x0660));

/** The turn as routing wrote it into the classifier prompt. */
export function readTurn(prompt) {
  const between = /<<<USER_MESSAGE\n([\s\S]*)\nUSER_MESSAGE>>>/u.exec(prompt);
  const items = [...prompt.matchAll(/^((?:ATT|FILE|LINK)\d+): ("(?:[^"\\]|\\.)*") \(([^)]*)\)$/gmu)].map(
    ([, handle, name, facts]) => {
      const file = JSON.parse(name);
      const ending = /\.(tar\.gz|[a-z0-9]{1,8})$/iu.exec(file)?.[1]?.toLowerCase() ?? '';
      return { handle, name: file, ending, family: FAMILIES.get(ending) ?? facts.split(',')[0] };
    },
  );
  const question = /^PENDING_QUESTION: (.*)$/mu.exec(prompt)?.[1] ?? 'none';
  return {
    message: between?.[1] ?? '',
    items,
    pending: question === 'none' ? null : JSON.parse(question),
    previous: /^PREVIOUS_ASSISTANT_TURN_KIND: (.*)$/mu.exec(prompt)?.[1] ?? 'UNKNOWN',
    hasManifest: prompt.includes('FILES_AND_LINKS'),
  };
}

export function loadCases(dir) {
  const byText = new Map();
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.jsonl'))) {
    for (const line of readFileSync(path.join(dir, name), 'utf8').split('\n')) {
      if (line.trim() === '') continue;
      const row = JSON.parse(line);
      const key = normal(row.request);
      byText.set(key, [...(byText.get(key) ?? []), row]);
    }
  }
  return byText;
}

/** Formats in the order the message names them. */
function formatsIn(text) {
  const found = FORMATS.flatMap(([format, words]) =>
    [...text.matchAll(words)].map((match) => ({ format, at: match.index, end: match.index + match[0].length })),
  );
  const kept = found.filter(
    (one) => !found.some((other) => other !== one && other.at <= one.at && other.end >= one.end && other.end - other.at > one.end - one.at),
  );
  return [...new Set(kept.sort((a, b) => a.at - b.at).map(({ format }) => format))];
}

function secondsOf(text) {
  const clock = /^(\d+):(\d{1,2})$/u.exec(text);
  return clock === null ? Number(text) : Number(clock[1]) * 60 + Number(clock[2]);
}

function opsIn(text, family, items) {
  const ops = [];
  const add = (when, op) => {
    if (when) ops.push(op);
  };
  const size = /(\d+(?:\.\d+)?)\s*(kb|mb|كيلو|ميجا)/iu.exec(text);
  const smaller = /small|compress|shrink|reduce|lighter|صغر|اصغر|أصغر|اضغط|ضغط|خفف/iu.test(text);
  const box = /(\d{2,5})\s*[x×*]\s*(\d{2,5})/iu.exec(text);
  const width = /(\d{2,5})\s*(?:px|pixels?|wide|بكسل)/iu.exec(text);
  const range = /(?:from\s+|من\s+)?(\d+(?::\d{2})?)\s*(?:-|to|until|الى|إلى|لـ?)\s*(\d+(?::\d{2})?)/iu.exec(text);
  const first = /(?:first|أول|اول)\s*(\d+)\s*(s|sec|seconds?|ثاني|ثواني|ثانية|pages?|صفح)?/iu.exec(text);
  if (family === 'image' || family === 'video') {
    if (box !== null) ops.push({ type: 'resize', width: Number(box[1]), height: Number(box[2]) });
    else if (width !== null) ops.push({ type: 'resize', width: Number(width[1]) });
  }
  if (smaller || size !== null) {
    const unit = size !== null && /mb|ميجا/iu.test(size[2]) ? 1_000_000 : 1_000;
    ops.push(size === null ? { type: 'compress' } : { type: 'compress', targetBytes: Math.round(Number(size[1]) * unit) });
  }
  const degrees = /180/u.test(text) ? 180 : /270|left|يسار/iu.test(text) ? 270 : 90;
  add(/rotat|لف|دور|اقلب/iu.test(text), { type: 'rotate', degrees });
  if (family === 'audio' || family === 'video') {
    if (first !== null) ops.push({ type: 'trim', startSec: 0, endSec: Number(first[1]) });
    else if (/trim|cut|clip|قص|اقطع/iu.test(text) && range !== null) {
      ops.push({ type: 'trim', startSec: secondsOf(range[1]), endSec: secondsOf(range[2]) });
    }
    add(/mute|no sound|without (?:sound|audio)|بدون صوت|اكتم/iu.test(text), { type: 'mute' });
    add(/louder|علي الصوت|ارفع الصوت/iu.test(text), { type: 'volume', gainDb: 6 });
    add(/quieter|وطي الصوت|اخفض الصوت/iu.test(text), { type: 'volume', gainDb: -6 });
    const speed = /(\d(?:\.\d+)?)\s*x\b/iu.exec(text);
    if (speed !== null) ops.push({ type: 'speed', factor: Number(speed[1]) });
  }
  if (family === 'pdf') {
    if (/page|صفح/iu.test(text)) {
      const one = /(?:page|pages|صفحة|صفحه|صفحات)\s*(\d+)/iu.exec(text);
      const span = range ?? (first === null ? null : ['', '1', first[1]]);
      const drop = /remove|delete|drop|without|احذف|امسح|شيل/iu.test(text);
      const asked = span === null ? one && [{ from: Number(one[1]), to: Number(one[1]) }] : [{ from: Number(span[1]), to: Number(span[2]) }];
      if (asked) ops.push({ type: 'pages', ranges: asked, ...(drop ? { drop: true } : {}) });
    }
    add(/split|قسم|افصل/iu.test(text) && !ops.some(({ type }) => type === 'pages'), { type: 'split', every: 1 });
  }
  add(items.length > 1 && /merge|combine|join|one file|ادمج|دمج|اجمع|ضم/iu.test(text), { type: 'merge' });
  add(items.length === 2 && /compare|diff|قارن|الفرق/iu.test(text), { type: 'compare' });
  add(items.length === 2 && /mail ?merge|letters?|certificates?|شهادات|دمج مراسلات/iu.test(text), { type: 'mail_merge' });
  if (family === 'data' || family === 'document' || family === 'spreadsheet') {
    const column = /column\s*(\d+)|عمود\s*(\d+)/iu.exec(text);
    const at = Number(column?.[1] ?? column?.[2] ?? 1);
    add(/\bsort|رتب/iu.test(text), { type: 'sort', column: at, ...(/desc|تنازلي/iu.test(text) ? { descending: true } : {}) });
    add(/dedup|duplicate|المكرر|مكرر/iu.test(text), { type: 'dedupe' });
  }
  if (/translate|ترجم/iu.test(text)) {
    const [language] = LANGUAGES.find(([, words]) => words.test(text)) ?? [isArabic(text) ? 'ar' : 'en'];
    ops.push({ type: 'translate', targetLanguage: language });
  }
  const secret = /SECRET_\d+/u.exec(text)?.[0];
  if (secret !== undefined) {
    const remove = /unlock|remove|open|decrypt|افتح|شيل|فك/iu.test(text);
    ops.push({ type: 'password', mode: remove ? 'remove' : 'add', passwordRef: secret });
  }
  add(/keep (?:the )?(?:metadata|location)/iu.test(text), { type: 'metadata', keep: true });
  return ops;
}

const intentOf = (file, confidence = 0.96) => ({
  intent: ['answer_only', 'ask', 'refuse', 'search_files', 'delete_files', 'send_file'].includes(file.action) ? 'TEXT' : 'FILE',
  fileFormat: file.outputFormats[0] === undefined || file.outputFormats[0] === 'same' ? null : file.outputFormats[0],
  confidence,
  file: { ops: [], ambiguity: null, refusal: null, ...file },
});

/** The files a message is about: named by their position, else attached now, else the newest. */
function sourcesOf(turn, text) {
  const attached = turn.items.filter(({ handle }) => handle.startsWith('ATT'));
  if (attached.length > 0) return attached;
  const links = turn.items.filter(({ handle }) => handle.startsWith('LINK'));
  if (/https?:\/\/|www\./iu.test(text) && links.length > 0) return links.slice(0, 1);
  const files = turn.items.filter(({ handle }) => handle.startsWith('FILE'));
  if (/\b(?:all|them|(?:the|these|those|my) files)\b|كلهم|كلها|الملفات/iu.test(text) || (/merge|ادمج|دمج/iu.test(text) && files.length > 1)) return files;
  return (files.length > 0 ? files : links).slice(0, 1);
}

function fromCase(rows, turn, sources, language) {
  const kind = turn.items.some(({ handle }) => handle.startsWith('ATT'))
    ? 'attachment'
    : turn.items.some(({ handle }) => handle.startsWith('FILE'))
      ? 'previous_file'
      : turn.items.length > 0
        ? 'link'
        : 'none';
  const matches = rows.filter(
    (row) => row.inputKind === kind || (kind === 'none' && row.inputKind === 'pasted_text'),
  );
  const endings = new Set(sources.map(({ ending }) => ending));
  const row = matches.find(({ inputFormats }) => inputFormats.some((format) => endings.has(format))) ?? matches[0];
  if (row === undefined) return null;
  const needs = ['convert', 'edit', 'fetch', 'archive', 'send_file', 'delete_files'].includes(row.expectedAction);
  const text = digits(turn.message);
  const pasted = row.inputKind === 'pasted_text' ? ['PASTE'] : [];
  const usesFiles = needs || (row.expectedAction === 'create' && sources.length > 0);
  const asks = row.expectedAction === 'ask';
  return {
    by: `case ${row.id}`,
    answer: intentOf({
      action: row.expectedAction,
      sources: usesFiles && sources.length > 0 ? sources.map(({ handle }) => handle) : pasted,
      outputFormats: row.outputFormats,
      ops: usesFiles ? opsIn(text, sources[0]?.family, sources) : [],
      ambiguity: asks ? { missing: sources.length === 0 ? 'source' : 'format', choices: [] } : null,
      refusal: row.expectedAction === 'refuse' ? 'unsupported' : null,
      language,
    }),
  };
}

function fromRules(turn, sources, language) {
  const text = digits(turn.message);
  const formats = formatsIn(text);
  const [source] = sources;
  const family = source?.family;
  const say = (file) => ({ by: 'rules', answer: intentOf({ language, ...file }) });
  const handles = sources.map(({ handle }) => handle);

  if (/^(?:find|search|list|show|دور|ابحث|فين|هات)\b.*\b(?:my )?(?:files?|ملفات|ملفاتي|ملفي)/iu.test(text) && formats.length === 0) {
    return say({ action: 'search_files', sources: [], outputFormats: [], library: null });
  }
  if (/\b(?:delete|remove)\b.*\bfiles?\b|احذف (?:ال)?ملف|امسح (?:ال)?ملف/iu.test(text)) {
    return say({ action: 'delete_files', sources: handles, outputFormats: [] });
  }
  if (/\b(?:e-?mail|send)\b.*\b(?:me|it|this|file)\b|ابعت(?:ه|ها)|ارسل(?:ه|ها)/iu.test(text) && handles.length > 0) {
    return say({ action: 'send_file', sources: handles, outputFormats: [], destination: /drive|درايف/iu.test(text) ? 'DRIVE' : 'EMAIL' });
  }

  const ops = opsIn(text, family, sources);
  const asksWork = formats.length > 0 || ops.length > 0;
  if (source !== undefined && asksWork) {
    if (source.handle.startsWith('LINK') && ops.length === 0) {
      return say({ action: 'fetch', sources: handles, outputFormats: formats.slice(-1) });
    }
    if (/unzip|extract|فك الضغط|استخرج/iu.test(text) && family === 'archive') {
      return say({ action: 'archive', sources: handles, outputFormats: [], ops });
    }
    const wanted = formats.filter((format) => format !== source.ending || formats.length === 1);
    const only = ops.map(({ type }) => type);
    if (['zip', '7z', 'tar', 'tar.gz'].includes(wanted.at(-1)) && family !== 'archive') {
      return say({ action: 'archive', sources: handles, outputFormats: wanted.slice(-1), ops });
    }
    if (only.includes('mail_merge') || (wanted.at(-1) === 'mp4' && family === 'image')) {
      return say({ action: 'create', sources: handles, outputFormats: wanted.length > 0 ? wanted : ['docx'], ops });
    }
    const edits = wanted.length === 0 || wanted.every((format) => format === source.ending);
    return say({ action: edits ? 'edit' : 'convert', sources: handles, outputFormats: edits ? ['same'] : wanted, ops });
  }
  if (/unzip|extract|فك الضغط/iu.test(text) && family === 'archive') {
    return say({ action: 'archive', sources: handles, outputFormats: [] });
  }
  if (source !== undefined && ['document', 'spreadsheet', 'presentation'].includes(family) &&
    /change|replace|add|edit|update|set |غير|بدل|ضيف|أضف|عدل/iu.test(text)) {
    return say({ action: 'edit', sources: handles, outputFormats: ['same'] });
  }
  if (formats.length > 0) {
    const words = text.split(/\s+/u).length;
    const bare = words <= 2;
    if (bare && turn.previous === 'TEXT') return say({ action: 'create', sources: ['THREAD'], outputFormats: formats });
    if (bare) return say({ action: 'ask', sources: [], outputFormats: formats, ambiguity: { missing: 'content', choices: [] } });
    const pasted = text.includes('\n') && text.length > 80;
    return say({ action: 'create', sources: pasted ? ['PASTE'] : [], outputFormats: formats });
  }
  return { by: 'rules', answer: { intent: 'TEXT', fileFormat: null, confidence: 0.97, ...(turn.hasManifest ? { file: { action: 'answer_only', language } } : {}) } };
}

/** `{ by, answer }` for one classifier prompt. */
export function planTurn(prompt, { scripted, cases }) {
  const turn = readTurn(prompt);
  const key = normal(turn.message);
  const own = turn.items.map(({ name }) => scripted.get(`${key}\n${name}`)).find((plan) => plan !== undefined) ?? scripted.get(key);
  if (own !== undefined) {
    return { by: 'scripted', answer: own.file === undefined ? intentOf({ language: 'und', sources: [], outputFormats: [], ...own }) : own };
  }
  const sources = sourcesOf(turn, turn.message);
  const language = isArabic(turn.message) ? 'ar' : 'en';
  return (
    fromCase(turn.pending === null ? (cases.get(key) ?? []) : [], turn, sources, language) ??
    fromRules(turn, sources, language)
  );
}

export const planKey = normal;
