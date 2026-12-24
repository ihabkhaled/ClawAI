import { readFile } from 'node:fs/promises';

import { FileErrorCode } from '@claw/shared-types';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import {
  ARABIC_DIGIT_LANGUAGES,
  NEIGHBOUR_LANGUAGES,
  NON_LATIN_LETTER,
  OCR_TABLE_OUTPUTS,
  OSD_MIN_ORIENTATION_CONFIDENCE,
  OSD_MIN_SCRIPT_CONFIDENCE,
  OSD_SCRIPTS,
  SCRIPT_LANGUAGES,
  UNSUPPORTED_SCRIPT_NAMES,
} from './ocr.constants';
import { OcrScript } from './ocr.enum';
import { OcrRefusal } from './ocr.error';
import { readArabicNumbers, withDoubts } from './ocr-arabic-digits.utility';
import { rotatePage } from './ocr-image.utility';
import { digitPicture, writeWithout } from './ocr-table-image.utility';
import { cleanText } from './ocr-text.utility';
import { withCheckedNumbers } from './ocr-text-numbers.utility';
import { runOcrTool } from './ocr-tool.utility';
import { meanConfidence, parseTsv } from './ocr-tsv.utility';
import type {
  OcrContext,
  OcrNumberOptions,
  OcrPageNumbers,
  OcrPageRequest,
  OcrPageResult,
  OcrPassOptions,
  OcrReading,
  OcrScriptGuess,
} from './ocr.types';

export function parseOsd(output: string): OcrScriptGuess {
  const fields = new Map(
    output.split('\n').map((line) => {
      const [label = '', value = ''] = line.split(':');
      return [label.trim(), value.trim()];
    }),
  );
  const oriented = Number(fields.get('Orientation confidence')) >= OSD_MIN_ORIENTATION_CONFIDENCE;
  const degrees = Number(fields.get('Rotate'));
  return {
    script: fields.get('Script') ?? '',
    confidence: Number(fields.get('Script confidence')) || 0,
    rotate: oriented && [90, 180, 270].includes(degrees) ? degrees : 0,
  };
}

/** Script and orientation. Too little text makes tesseract fail here; then nothing is assumed. */
async function detect(context: OcrContext, image: string): Promise<OcrScriptGuess> {
  const args = [image, 'stdout', '--psm', '0'];
  const maxMs = context.settings.pageTimeoutMs;
  const result = await runOcrTool(context, ExternalTool.TESSERACT, args, maxMs);
  return parseOsd(result.status === ToolStatus.OK ? result.stdout.toString('utf8') : '');
}

/** The switched-on languages of a script; empty when the script's own language is off. */
export function languagesOf(script: OcrScript, enabled: ReadonlySet<string>): string[] {
  const all = SCRIPT_LANGUAGES.get(script) ?? [];
  // English only helps the other scripts; alone it cannot read them.
  const readable = all.some((code, index) => enabled.has(code) && (index === 0 || code !== 'eng'));
  return readable ? all.filter((code) => enabled.has(code)) : [];
}

/**
 * The scripts worth trying, best first. A confidently detected script the image has no data for, or
 * whose languages are switched off, is refused by name instead of being read as another one.
 */
export function scriptOrder(guess: OcrScriptGuess, enabled: ReadonlySet<string>): OcrScript[] {
  const usable = [...SCRIPT_LANGUAGES.keys()].filter(
    (script) => languagesOf(script, enabled).length > 0,
  );
  const detected = OSD_SCRIPTS.get(guess.script);
  const sure = guess.confidence >= OSD_MIN_SCRIPT_CONFIDENCE;
  const off = detected !== undefined && !usable.includes(detected);
  if (usable.length === 0 || (sure && (off || UNSUPPORTED_SCRIPT_NAMES.has(guess.script)))) {
    const errorParams = { reason: 'ocr_language_missing', script: guess.script };
    throw new OcrRefusal(FileErrorCode.UNSUPPORTED_SOURCE, errorParams);
  }
  // Even an unsure guess is a better first try than the order of the list.
  return detected !== undefined && usable.includes(detected)
    ? [detected, ...usable.filter((script) => script !== detected)]
    : usable;
}

async function pass(
  context: OcrContext,
  image: string,
  script: OcrScript,
  options: OcrPassOptions,
): Promise<OcrReading> {
  const { base, withPdf, maxMs } = options;
  const languages = options.languages ?? languagesOf(script, context.settings.languages);
  const dpi = String(context.settings.dpi);
  const layers = withPdf ? ['txt', 'tsv', 'pdf'] : ['txt', 'tsv'];
  // A table reads as one block (6); a page of text needs its layout worked out first (3).
  const psm = OCR_TABLE_OUTPUTS.has(context.job.outputFormat) ? '6' : '3';
  const args = [image, base, '-l', languages.join('+'), '--psm', psm, '--dpi', dpi, ...layers];
  const result = await runOcrTool(context, ExternalTool.TESSERACT, args, maxMs);
  if (result.status !== ToolStatus.OK) {
    throw new OcrRefusal(FileErrorCode.CONVERSION_FAILED);
  }
  const words = parseTsv(await readFile(`${base}.tsv`, 'utf8'));
  return {
    confidence: meanConfidence(words),
    text: cleanText(await readFile(`${base}.txt`, 'utf8')),
    words,
    script,
    languages,
    ...(withPdf && { pdfPath: `${base}.pdf` }),
  };
}

/**
 * Whether a reading needs no second guess: it is confident, or it is good enough to deliver in the
 * script that was detected, or the page is blank (nothing read and no script seen).
 */
function isSettled(context: OcrContext, guess: OcrScriptGuess, reading: OcrReading): boolean {
  const { warnConfidence, minConfidence } = context.settings;
  const detected =
    guess.confidence >= OSD_MIN_SCRIPT_CONFIDENCE &&
    OSD_SCRIPTS.get(guess.script) === reading.script;
  return (
    reading.confidence >= (detected ? Math.min(minConfidence, warnConfidence) : warnConfidence) ||
    (reading.words.length === 0 && guess.script === '')
  );
}

/** A second guess. One that fails or runs out of time costs nothing: the first reading stands. */
async function tryPass(
  context: OcrContext,
  image: string,
  script: OcrScript,
  options: OcrPassOptions,
): Promise<OcrReading | null> {
  try {
    return await pass(context, image, script, options);
  } catch (error: unknown) {
    if (context.job.signal.aborted) {
      throw error;
    }
    return null;
  }
}

/** Reads the page again with one language's own data when the first reading looks like it. */
async function withNeighbour(
  context: OcrContext,
  image: string,
  first: OcrReading,
  options: OcrPassOptions,
): Promise<OcrReading> {
  const { languages, warnConfidence } = context.settings;
  const { script } = first;
  const isTable = OCR_TABLE_OUTPUTS.has(context.job.outputFormat);
  const neighbour = (script && NEIGHBOUR_LANGUAGES.get(script))?.find(
    ({ language, isForTables, matches }) =>
      languages.has(language) && (isTable || !isForTables) && matches(first.text),
  );
  if (script === undefined || neighbour === undefined || options.maxMs <= 0) {
    return first;
  }
  const own = [neighbour.language, 'eng'].filter((code) => languages.has(code));
  const second = await tryPass(context, image, script, { ...options, languages: own });
  if (second === null) {
    return first;
  }
  if (neighbour.isCertain && Math.max(first.confidence, second.confidence) < warnConfidence) {
    const errorParams = { reason: 'ocr_language_missing', script: neighbour.name };
    throw new OcrRefusal(FileErrorCode.UNSUPPORTED_SOURCE, errorParams);
  }
  const isEnough = neighbour.isCertain || neighbour.isForTables;
  const wanted = isEnough ? Math.min(warnConfidence, first.confidence) : first.confidence;
  return second.confidence >= wanted ? second : first;
}

/**
 * A short text gives no script to go by, and then a wrong script scores as high as a right one that is
 * hard to read (up to 74 of 100, measured). When two disagree and neither is sure, neither is true.
 * Every pass also knows Latin letters, so a reading in them alone is no disagreement.
 */
function assertOneScript(context: OcrContext, best: OcrReading, rival: OcrReading | null): void {
  const { warnConfidence } = context.settings;
  if (rival && best.confidence < warnConfidence && rival.confidence > best.confidence) {
    throw new OcrRefusal(FileErrorCode.VERIFY_FAILED, {
      check: 'ocr_confidence',
      got: rival.confidence,
      limit: warnConfidence,
    });
  }
}

/**
 * Reads the words of one page. When the first script gives a weak result the others are tried until
 * `triesUntil` (epoch ms) and the most confident one is kept.
 */
async function recogniseWords(
  context: OcrContext,
  image: string,
  request: OcrPageRequest & { guess: OcrScriptGuess },
  triesUntil: number,
): Promise<OcrReading> {
  const { previous, base, withPdf, guess } = request;
  const order = scriptOrder(guess, context.settings.languages);
  // With nothing detected on this page, the script of the page before it goes first.
  const candidates =
    previous !== undefined && guess.confidence < OSD_MIN_SCRIPT_CONFIDENCE
      ? [previous, ...order.filter((script) => script !== previous)]
      : order;
  const [first, ...others] = candidates;
  if (first === undefined) {
    throw new OcrRefusal(FileErrorCode.CONVERSION_FAILED);
  }
  const { pageTimeoutMs, warnConfidence } = context.settings;
  const reading = await pass(context, image, first, {
    base: `${base}-0`,
    withPdf,
    maxMs: pageTimeoutMs,
  });
  let best = await withNeighbour(context, image, reading, {
    base: `${base}-own`,
    withPdf,
    maxMs: Math.min(pageTimeoutMs, triesUntil - Date.now()),
  });
  if (isSettled(context, guess, best)) {
    return best;
  }
  let rival: OcrReading | null = null;
  for (const [index, script] of others.entries()) {
    const maxMs = Math.min(pageTimeoutMs, triesUntil - Date.now());
    if (maxMs <= 0 || best.confidence >= warnConfidence) {
      break;
    }
    const options = { base: `${base}-${String(index + 1)}`, withPdf, maxMs };
    const attempt = await tryPass(context, image, script, options);
    // Another script's model can score noise fairly high: it replaces the first only when sure.
    if (attempt !== null && attempt.confidence >= Math.max(warnConfidence, best.confidence)) {
      best = await withNeighbour(context, image, attempt, {
        base: `${base}-own-${String(index + 1)}`,
        withPdf,
        maxMs: Math.min(pageTimeoutMs, triesUntil - Date.now()),
      });
    } else if (
      attempt !== null &&
      NON_LATIN_LETTER.test(attempt.text) &&
      attempt.confidence > (rival?.confidence ?? 0)
    ) {
      rival = attempt;
    }
  }
  // Beside other pages the doubtful one is delivered and named instead.
  if (guess.confidence < OSD_MIN_SCRIPT_CONFIDENCE && previous === undefined) {
    assertOneScript(context, best, rival);
  }
  return best;
}

/** The words need their share of the time too. */
function numberOptions({ settings }: OcrContext, triesUntil: number): OcrNumberOptions {
  const share = Math.min(settings.pageTimeoutMs, (triesUntil - Date.now()) / 2);
  return { sureFrom: settings.numberConfidence, until: Date.now() + share };
}

/** The numbers of a table in Arabic digits: tesseract reads those badly and is sure of it. */
async function tableNumbers(
  context: OcrContext,
  image: string,
  triesUntil: number,
): Promise<OcrPageNumbers> {
  const { languages } = context.settings;
  const isRead = ARABIC_DIGIT_LANGUAGES.some((language) => languages.has(language));
  return isRead
    ? readArabicNumbers(await digitPicture(image), numberOptions(context, triesUntil))
    : { numbers: [], unsure: [] };
}

/** A page of text. Every number in it is read twice when its letters are Arabic ones. */
async function recogniseText(
  context: OcrContext,
  image: string,
  request: OcrPageRequest & { guess: OcrScriptGuess },
  triesUntil: number,
): Promise<OcrReading> {
  const reading = await recogniseWords(context, image, request, triesUntil);
  return reading.script === OcrScript.ARABIC
    ? withCheckedNumbers(image, reading, {
        ...numberOptions(context, triesUntil),
        canCorrect: !request.withPdf,
      })
    : reading;
}

/** Reads one page: the numbers of a table in Arabic digits on their own, then every word. */
export async function recognisePage(
  context: OcrContext,
  image: string,
  request: OcrPageRequest,
  triesUntil: number,
): Promise<OcrPageResult> {
  const guess = await detect(context, image);
  if (guess.rotate !== 0) {
    await rotatePage(image, guess.rotate);
  }
  const { page, base } = request;
  if (!OCR_TABLE_OUTPUTS.has(context.job.outputFormat)) {
    return { ...(await recogniseText(context, image, { ...request, guess }, triesUntil)), page };
  }
  const found = await tableNumbers(context, image, triesUntil);
  const { numbers } = found;
  if (numbers.length === 0) {
    const read = await recogniseWords(context, image, { ...request, guess }, triesUntil);
    return { ...read, page, words: withDoubts(read.words, found) };
  }
  const rest = `${base}-words.png`;
  await writeWithout(image, numbers, rest);
  const arabic = { script: OcrScript.ARABIC, confidence: 100, rotate: 0 };
  const read = await recogniseWords(context, rest, { ...request, guess: arabic }, triesUntil);
  const words = [...withDoubts(read.words, found), ...numbers];
  const text = [read.text, ...numbers.map((number) => number.text)].join(' ').trim();
  return { ...read, page, words, text, confidence: meanConfidence(words) };
}
