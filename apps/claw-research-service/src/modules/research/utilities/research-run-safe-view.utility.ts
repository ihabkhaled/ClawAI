import type { JsonArray, JsonObject, JsonValue } from '../../../common/types/json.types';
import {
  safeFailureText,
  safeStoredWarning,
  safeTraceEntry,
} from '../../../common/utilities/stored-failure-text.utility';
import type { ResearchRun } from '../../../generated/prisma';
import type { ResearchRunView } from '../types/research-run-view.types';
import {
  researchRunErrorCodeOf,
  researchRunErrorMessageKeyOf,
} from './research-run-error-code.utility';

const isJsonObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `list` with `change` applied; the same array when nothing changed. */
function changed(list: JsonArray, change: (item: JsonValue) => JsonValue): JsonArray {
  const next = list.map(change);
  return next.some((item, index) => item !== list.at(index)) ? next : list;
}

function safeBundle(bundle: JsonValue): JsonValue {
  if (!isJsonObject(bundle) || !Array.isArray(bundle['warnings'])) {
    return bundle;
  }
  const warnings = changed(bundle['warnings'], (warning) =>
    typeof warning === 'string' ? safeStoredWarning(warning) : warning,
  );
  return warnings === bundle['warnings'] ? bundle : { ...bundle, warnings };
}

/**
 * The run as a browser may read it: rows written before 2026-12-03 hold driver and provider error
 * text in `errorMessage`, `bundle.warnings` and `trace`. A copy only; the row is untouched.
 *
 * A run with an error also gets the stable `errorCode` and the `errorMessageKey` a client translates; they
 * are read from the already-safe sentence, so what identifies the failure is never stored text. A run with
 * no error and nothing to replace is returned as it is.
 */
export function toSafeRunView(run: ResearchRun): ResearchRunView {
  const errorMessage =
    typeof run.errorMessage === 'string' ? safeFailureText(run.errorMessage) : run.errorMessage;
  const bundle = safeBundle(run.bundle);
  const trace = Array.isArray(run.trace)
    ? changed(run.trace, (entry) => safeTraceEntry(entry))
    : run.trace;
  const same = errorMessage === run.errorMessage && bundle === run.bundle && trace === run.trace;
  const base: ResearchRun = same ? run : { ...run, errorMessage, bundle, trace };
  if (typeof errorMessage !== 'string') {
    return base;
  }
  const errorCode = researchRunErrorCodeOf(errorMessage);
  return { ...base, errorCode, errorMessageKey: researchRunErrorMessageKeyOf(errorCode) };
}
