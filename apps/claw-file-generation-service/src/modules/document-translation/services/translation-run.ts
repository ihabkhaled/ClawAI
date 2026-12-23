import { FileErrorCode } from '@claw/shared-types';

import { UNCHANGED_MIN_SEGMENTS } from '../constants/document-translation.constants';
import { TranslationReason } from '../enums/document-translation.enums';
import { TranslationError } from '../errors/translation.error';
import type {
  Answers,
  TranslationContext,
  TranslationModelPort,
  TranslationModelResponse,
  TranslationOutcome,
  TranslationRun,
  TranslationSettingValues,
  TranslationUnit,
  WireSegment,
  WorkItem,
} from '../types/document-translation.types';
import {
  acceptable,
  canMark,
  keepEdges,
  needsTranslation,
  splitMarked,
  toBatches,
  unitNeedsTranslation,
  wireText,
} from '../utilities/segment.utility';

function timedOut(): TranslationError {
  return new TranslationError(FileErrorCode.TIMEOUT, TranslationReason.TIMEOUT);
}

/** The port call, abandoned as soon as the job is out of time even if the port ignores the signal. */
async function call(
  { model, run }: TranslationContext,
  segments: readonly WireSegment[],
): Promise<TranslationModelResponse> {
  const { signal, request } = run;
  if (signal.aborted) {
    throw timedOut();
  }
  let stop = (): void => undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    stop = () => reject(timedOut());
    signal.addEventListener('abort', stop, { once: true });
  });
  try {
    const { userId, requestId, targetLanguage, writer } = request;
    const reply = model.translate({
      userId,
      requestId,
      targetLanguage,
      writer,
      segments,
      signal,
    });
    return await Promise.race([reply, aborted]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

const tokens = (value: number): number => (Number.isSafeInteger(value) && value > 0 ? value : 0);

/** Records what the call cost and keeps every answer that can be used; returns what is left. */
function accept(
  context: TranslationContext,
  pending: readonly WorkItem[],
  reply: TranslationModelResponse,
  answers: Answers,
): WorkItem[] {
  context.run.usage.push({
    inputTokens: tokens(reply.inputTokens),
    outputTokens: tokens(reply.outputTokens),
    provider: reply.provider,
    model: reply.model,
    settledReservationIds: reply.settledReservationIds,
  });
  const byId = new Map(reply.segments.map((segment) => [segment.id, segment.text]));
  return pending.filter((item) => {
    const text = byId.get(item.id);
    const parts = context.marks.get(item.id) ?? 1;
    const limit = context.settings.maxLengthPercent;
    if (typeof text !== 'string' || !acceptable(item, text, parts, limit)) {
      return true;
    }
    answers.set(item.id, text.trim());
    return false;
  });
}

/** One batch: asks again for whatever came back missing or broken, up to the attempt limit. */
async function translateBatch(
  context: TranslationContext,
  batch: readonly WorkItem[],
): Promise<TranslationOutcome> {
  const { maxAttempts } = context.settings;
  const answers: Answers = new Map();
  let pending = [...batch];
  let failures = 0;
  for (let attempt = 0; attempt < maxAttempts && pending.length > 0; attempt += 1) {
    try {
      const reply = await call(context, pending);
      pending = accept(context, pending, reply, answers);
    } catch (error) {
      if (error instanceof TranslationError) {
        throw error;
      }
      failures += 1;
    }
  }
  if (failures === maxAttempts) {
    throw new TranslationError(
      FileErrorCode.ENGINE_UNAVAILABLE,
      TranslationReason.MODEL_UNAVAILABLE,
    );
  }
  return { answers, missing: pending };
}

async function translateItems(
  context: TranslationContext,
  items: readonly WorkItem[],
): Promise<TranslationOutcome> {
  const answers: Answers = new Map();
  const missing: WorkItem[] = [];
  const { batchSegments, batchChars } = context.settings;
  for (const batch of toBatches(items, batchSegments, batchChars)) {
    const result = await translateBatch(context, batch);
    for (const [id, value] of result.answers) {
      answers.set(id, value);
    }
    missing.push(...result.missing);
  }
  return { answers, missing };
}

/** Identical text is sent once. */
function collect(texts: readonly string[], prefix: string): Map<string, WorkItem> {
  const items = new Map<string, WorkItem>();
  for (const text of texts) {
    if (!items.has(text)) {
      items.set(text, { id: `${prefix}${String(items.size + 1)}`, text });
    }
  }
  return items;
}

function assertNotEcho(items: Iterable<WorkItem>, answers: Answers): void {
  const sent = [...items].filter((item) => answers.has(item.id));
  const echoed = sent.every((item) => answers.get(item.id) === item.text);
  if (sent.length >= UNCHANGED_MIN_SEGMENTS && echoed) {
    throw TranslationError.verify(TranslationReason.UNCHANGED, sent.length);
  }
}

/** Pieces of the units whose marked form was never answered properly, translated one by one. */
async function translatePieces(
  context: TranslationContext,
  units: readonly TranslationUnit[],
): Promise<(part: string) => string> {
  const texts = units.flatMap((unit) => unit.parts.filter(needsTranslation).map((p) => p.trim()));
  const items = collect(texts, 'p');
  const { answers, missing } = await translateItems({ ...context, marks: new Map() }, [
    ...items.values(),
  ]);
  if (missing.length > 0) {
    throw TranslationError.verify(TranslationReason.SEGMENT_MISSING, missing.length);
  }
  return (part) => {
    const item = items.get(part.trim());
    return item ? keepEdges(part, answers.get(item.id) ?? '') : part;
  };
}

function assemble(
  unit: TranslationUnit,
  answer: string | undefined,
  piece: (part: string) => string,
): string[] {
  if (!unitNeedsTranslation(unit)) {
    return [...unit.parts];
  }
  if (answer === undefined) {
    return unit.parts.map(piece);
  }
  if (unit.parts.length === 1) {
    return [keepEdges(unit.parts.at(0) ?? '', answer)];
  }
  return splitMarked(answer, unit.parts.length) ?? unit.parts.map(piece);
}

/**
 * Translations for every unit, or an error: nothing is left in the source language by accident.
 * Units without letters are returned as they are.
 */
export async function translateUnits(
  model: TranslationModelPort,
  run: TranslationRun,
  units: readonly TranslationUnit[],
  settings: TranslationSettingValues,
): Promise<string[][]> {
  const wanted = units.filter(unitNeedsTranslation);
  const whole = wanted.filter(canMark);
  const items = collect(whole.map(wireText), 's');
  const marks = new Map(
    whole.map((unit) => [items.get(wireText(unit))?.id ?? '', unit.parts.length]),
  );
  const context: TranslationContext = { model, run, settings, marks };
  const { answers, missing } = await translateItems(context, [...items.values()]);
  if (missing.some((item) => (marks.get(item.id) ?? 1) === 1)) {
    throw TranslationError.verify(TranslationReason.SEGMENT_MISSING, missing.length);
  }
  assertNotEcho(items.values(), answers);
  const answerFor = (unit: TranslationUnit): string | undefined =>
    canMark(unit) ? answers.get(items.get(wireText(unit))?.id ?? '') : undefined;
  const broken = wanted.filter((unit) => answerFor(unit) === undefined);
  const piece = await translatePieces(context, broken);
  return units.map((unit) => assemble(unit, answerFor(unit), piece));
}
