import { APPROX_CHARS_PER_TOKEN } from '../../../common/constants/execution.constants';
import { FILE_FIT_BUDGET_SHARE } from '../constants/evidence-fit.constants';
import { MAX_FILE_CONTENT_LENGTH } from '../constants/file-content.constants';
import type { AssembledContext, FileContentResponse } from '../types/context.types';
import type { ThreadSettings } from '../types/execution.types';
import type { OversizedFile } from '../types/oversized-file.types';
import { resolveModelTokenBudget } from './model-token-budget.utility';
import { withPlanInputRoom } from './plan-input-room.utility';
import { fitFileTextsByRelevance } from './relevant-chunks.utility';

/** The answering model's input window or the plan's room, whichever is smaller, in characters. */
export function inputWindowChars(settings: ThreadSettings | undefined): number {
  return (
    resolveModelTokenBudget({
      contextWindowTokens: settings?.contextWindowTokens ?? null,
      provider: settings?.provider ?? null,
      requestedOutputTokens: settings?.maxTokens ?? null,
      inputCeilingTokens: settings?.planSharedTokens,
      systemOverheadTokens: 0,
      toolOverheadTokens: 0,
    }).availableInputTokens * APPROX_CHARS_PER_TOKEN
  );
}

/**
 * Fits attached files' texts to the window, in place: files that fit arrive whole, a larger one is fitted by
 * relevance over its whole text (ADR-219). A file the fit had to cut keeps its WHOLE text aside in the returned list so
 * the answer step can read it in parts (ADR-231). One piece of logic for the first fit (`ContextAssemblyManager`) and
 * for a lane's own fit (`fitContextToLane`).
 */
export function fitTextFilesToWindow(
  files: FileContentResponse[],
  windowChars: number,
  question: string,
): OversizedFile[] {
  const textFiles = files.filter((file) => (file.extractedText ?? '').length > 0);
  const fileTexts = fitFileTextsByRelevance(
    textFiles.map((file) => file.extractedText ?? ''),
    Math.floor(windowChars * FILE_FIT_BUDGET_SHARE),
    MAX_FILE_CONTENT_LENGTH,
    question,
  );
  const fittedTexts = fileTexts.texts[Symbol.iterator]();
  const oversized: OversizedFile[] = [];
  for (const file of textFiles) {
    const whole = file.extractedText ?? '';
    file.extractedText = fittedTexts.next().value ?? '';
    if (file.extractedText !== whole) {
      oversized.push({ fileId: file.id, filename: file.filename, text: whole });
    }
  }
  return oversized;
}

/**
 * The same context fitted to ONE lane's own window (ADR-231 amendment, 2026-11-28).
 *
 * The shared context was fitted to the smallest lane's window (Compare) or to the conservative default (Consensus,
 * Escalation, the labs). A lane with a bigger window gets the file whole when it fits, and a lane with a smaller one
 * gets a file the shared fit let through listed as oversized, so each lane reads in parts sized to itself. Only files
 * are refitted: history, memories and packs keep the shared fit.
 */
export function fitContextToLane(
  context: AssembledContext,
  laneSettings: ThreadSettings | undefined,
  question: string,
): AssembledContext {
  const whole = new Map((context.oversizedFiles ?? []).map((file) => [file.fileId, file.text]));
  const files = context.fileContents.map((file) =>
    whole.has(file.id) ? { ...file, extractedText: whole.get(file.id) } : { ...file },
  );
  // The lane's window may be bigger than the shared one; the plan's room is not.
  const settings = withPlanInputRoom(laneSettings, context.modelBudget);
  const oversizedFiles = fitTextFilesToWindow(files, inputWindowChars(settings), question);
  return { ...context, fileContents: files, oversizedFiles };
}
