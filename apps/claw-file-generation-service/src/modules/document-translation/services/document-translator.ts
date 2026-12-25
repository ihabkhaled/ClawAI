import { FileErrorCode, FileFormat } from '@claw/shared-types';

import { LimitUnit } from '../../../common/enums';
import { openOoxml } from '../utilities/ooxml-document.utility';
import { openText } from '../utilities/text-document.utility';
import { LANGUAGE_TAG, MAX_HOLDS_PER_LINE } from '../constants/document-translation.constants';
import { TranslationReason } from '../enums/document-translation.enums';
import { TranslationError } from '../errors/translation.error';
import { documentTranslationSettings } from '../settings/document-translation.settings';
import type {
  OpenedDocument,
  TokenReservation,
  TranslationModelPort,
  TranslationRequest,
  TranslationResult,
  TranslationRun,
  TranslationSettingValues,
  TranslationTokenMeterPort,
  TranslationUsage,
} from '../types/document-translation.types';
import { unitNeedsTranslation } from '../utilities/segment.utility';
import { translateUnits } from './translation-run';

const SWITCHES = new Map<FileFormat, keyof TranslationSettingValues>([
  [FileFormat.DOCX, 'docxEnabled'],
  [FileFormat.XLSX, 'xlsxEnabled'],
  [FileFormat.PPTX, 'pptxEnabled'],
  [FileFormat.SRT, 'subtitlesEnabled'],
  [FileFormat.VTT, 'subtitlesEnabled'],
  [FileFormat.TXT, 'textEnabled'],
  [FileFormat.MD, 'textEnabled'],
]);

export function defaultTranslationSettings(): TranslationSettingValues {
  return Object.fromEntries(
    Object.entries(documentTranslationSettings.settings).map(([name, definition]) => [
      name,
      definition.default,
    ]),
  ) as TranslationSettingValues;
}

function open(
  bytes: Buffer,
  format: FileFormat,
  settings: TranslationSettingValues,
): Promise<OpenedDocument> {
  const office = [FileFormat.DOCX, FileFormat.XLSX, FileFormat.PPTX];
  return office.includes(format)
    ? openOoxml(bytes, format, settings)
    : Promise.resolve().then(() => openText(bytes, format, settings.maxLines));
}

function switchedOn(settings: TranslationSettingValues, name: string): boolean {
  return Object.entries(settings).some(([key, value]) => key === name && value === true);
}

function assertRequest(request: TranslationRequest, settings: TranslationSettingValues): void {
  const toggle = SWITCHES.get(request.format);
  if (toggle === undefined) {
    throw new TranslationError(FileErrorCode.UNSUPPORTED_FORMAT, TranslationReason.INVALID_FILE);
  }
  if (!settings.enabled || !switchedOn(settings, toggle)) {
    throw new TranslationError(FileErrorCode.ENGINE_UNAVAILABLE, TranslationReason.DISABLED);
  }
  if (!LANGUAGE_TAG.test(request.targetLanguage)) {
    throw new TranslationError(FileErrorCode.UNSUPPORTED_FORMAT, TranslationReason.BAD_LANGUAGE);
  }
  if (request.bytes.length > settings.maxInputBytes) {
    throw TranslationError.limit(settings.maxInputBytes, request.bytes.length, LimitUnit.BYTES);
  }
}

/** Size limits of the text; returns the number of characters that will be sent. */
function measure(document: OpenedDocument, settings: TranslationSettingValues): number {
  const wanted = document.units.filter(unitNeedsTranslation);
  if (wanted.length > settings.maxSegments) {
    throw TranslationError.limit(settings.maxSegments, wanted.length, LimitUnit.ITEMS);
  }
  let total = 0;
  for (const unit of wanted) {
    const { length } = unit.parts.join('');
    if (length > settings.maxSegmentChars) {
      throw TranslationError.limit(settings.maxSegmentChars, length, LimitUnit.CHARACTERS);
    }
    total += length;
  }
  if (total === 0) {
    throw new TranslationError(
      FileErrorCode.UNSUPPORTED_SOURCE,
      TranslationReason.NOTHING_TO_TRANSLATE,
    );
  }
  if (total > settings.maxChars) {
    throw TranslationError.limit(settings.maxChars, total, LimitUnit.CHARACTERS);
  }
  return total;
}

function estimate(chars: number, settings: TranslationSettingValues): number {
  const input = Math.ceil(chars / settings.charsPerToken);
  const calls = Math.ceil(chars / settings.batchChars);
  return (
    Math.ceil(input * (1 + settings.outputPercent / 100)) + calls * settings.batchOverheadTokens
  );
}

/**
 * One ledger line per model used; the reservation is reconciled by the first of them. Calls a credit hold already
 * recorded never share a line with calls it did not: auth-service keeps or skips the usage row of a whole line.
 */
function byModel(usage: readonly TranslationUsage[]): TranslationUsage[] {
  const lines: TranslationUsage[] = [];
  for (const item of usage) {
    const ids = item.settledReservationIds ?? [];
    const index = lines.findIndex((line) => {
      const held = line.settledReservationIds?.length ?? 0;
      return (
        line.provider === item.provider &&
        line.model === item.model &&
        held > 0 === ids.length > 0 &&
        held + ids.length <= MAX_HOLDS_PER_LINE
      );
    });
    const sum = index === -1 ? undefined : lines.at(index);
    if (sum === undefined) {
      lines.push(item);
      continue;
    }
    lines.splice(index, 1, {
      ...item,
      inputTokens: item.inputTokens + sum.inputTokens,
      outputTokens: item.outputTokens + sum.outputTokens,
      settledReservationIds:
        ids.length === 0 ? undefined : [...(sum.settledReservationIds ?? []), ...ids],
    });
  }
  return lines;
}

/** Line wrapping and escaping of text formats may change these; nothing else may differ. */
const loose = (value: string): string => value.replaceAll(/[\s\\→>-]+/gu, '');

/**
 * The written file must open again and hold exactly the text that was meant to be in it. All texts are
 * compared, kept ones included: a translation may read like a name that is kept elsewhere.
 */
async function verify(
  output: Buffer,
  format: FileFormat,
  wanted: readonly string[],
  settings: TranslationSettingValues,
): Promise<void> {
  if (output.length > settings.maxOutputBytes) {
    throw TranslationError.limit(settings.maxOutputBytes, output.length, LimitUnit.BYTES);
  }
  let written: string[];
  try {
    const reopened = await open(output, format, {
      ...settings,
      maxUnpackedBytes: settings.maxUnpackedBytes * 2,
      maxLines: settings.maxLines * 2,
      // Setting the text direction adds up to four elements to a paragraph of three.
      maxXmlElements: settings.maxXmlElements * 3,
    });
    written = reopened.texts(reopened.units.map((unit) => unit.parts));
  } catch {
    throw TranslationError.verify(TranslationReason.VERIFY);
  }
  const exact = [FileFormat.DOCX, FileFormat.XLSX, FileFormat.PPTX].includes(format);
  const same = (text: string, index: number): boolean =>
    exact ? text === wanted.at(index) : loose(text) === loose(wanted.at(index) ?? '');
  if (written.length !== wanted.length || !written.every(same)) {
    throw TranslationError.verify(TranslationReason.VERIFY);
  }
}

function failure(error: unknown): TranslationResult {
  if (error instanceof TranslationError) {
    const errorParams = { ...error.params, reason: error.reason };
    return { ok: false, errorCode: error.code, errorParams };
  }
  return {
    ok: false,
    errorCode: FileErrorCode.CONVERSION_FAILED,
    errorParams: { reason: TranslationReason.VERIFY },
  };
}

/**
 * Whole-document translation that keeps the file's structure. The host supplies the model and the
 * token meter; it also scans the input before and the output after (rules/73).
 */
export class DocumentTranslator {
  private running = 0;

  constructor(
    private readonly model: TranslationModelPort,
    private readonly meter: TranslationTokenMeterPort,
    private readonly readSettings: () => TranslationSettingValues = defaultTranslationSettings,
  ) {}

  async translate(request: TranslationRequest): Promise<TranslationResult> {
    const settings = this.readSettings();
    if (this.running >= settings.maxConcurrentJobs) {
      return failure(new TranslationError(FileErrorCode.BUSY, TranslationReason.BUSY));
    }
    this.running += 1;
    try {
      return await this.run(request, settings);
    } catch (error) {
      return failure(error);
    } finally {
      this.running -= 1;
    }
  }

  private async run(
    request: TranslationRequest,
    settings: TranslationSettingValues,
  ): Promise<TranslationResult> {
    assertRequest(request, settings);
    const timeout = AbortSignal.timeout(settings.timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
    const document = await open(request.bytes, request.format, settings);
    const wanted = estimate(measure(document, settings), settings);
    const hold = await this.reserve(request, wanted);
    const run: TranslationRun = { request, signal, usage: [] };
    let output: Buffer;
    try {
      const translations = await translateUnits(this.model, run, document.units, settings);
      output = await document.write(translations);
      await verify(output, request.format, document.texts(translations), settings);
    } catch (error) {
      // Tokens a provider already spent are settled; an untouched reservation is given back.
      await this.settle(request, hold, run.usage);
      throw error;
    }
    const metered = await this.settle(request, hold, run.usage);
    const translated = document.units.filter(unitNeedsTranslation).length;
    return {
      ok: true,
      output,
      format: request.format,
      metered,
      report: {
        segments: document.units.length,
        translated,
        skipped: document.units.length - translated,
        notes: document.notes,
      },
    };
  }

  /** Fails closed: no model call without a reservation. */
  private async reserve(
    { userId, requestId }: TranslationRequest,
    tokens: number,
  ): Promise<{ tokens: number; reservationId: string | undefined }> {
    let decision: TokenReservation;
    try {
      decision = await this.meter.reserve(userId, tokens, requestId);
    } catch {
      throw new TranslationError(
        FileErrorCode.ENGINE_UNAVAILABLE,
        TranslationReason.METER_UNAVAILABLE,
      );
    }
    if (!decision.ok) {
      throw new TranslationError(
        FileErrorCode.PLAN_LIMIT,
        decision.providerCostReached === true
          ? TranslationReason.USAGE_LIMIT
          : TranslationReason.NO_ALLOWANCE,
      );
    }
    return { tokens: decision.estimate ?? tokens, reservationId: decision.reservationId };
  }

  private async settle(
    { userId, requestId }: TranslationRequest,
    { tokens, reservationId }: { tokens: number; reservationId: string | undefined },
    usage: readonly TranslationUsage[],
  ): Promise<boolean> {
    try {
      if (usage.length === 0) {
        await this.meter.release(userId, tokens, requestId, reservationId);
        return true;
      }
      for (const [index, line] of byModel(usage).entries()) {
        const held =
          index === 0 ? { estimatedTokens: tokens, reservationId } : { estimatedTokens: 0 };
        const answer = await this.meter.finalize({ ...line, userId, ...held }, requestId);
        // Settled before by whoever took this job over: the rest is theirs too.
        if (answer?.settled === false) {
          return true;
        }
      }
      return true;
    } catch {
      return false;
    }
  }
}
