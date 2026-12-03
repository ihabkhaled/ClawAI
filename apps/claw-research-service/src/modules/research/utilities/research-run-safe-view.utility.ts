import {
  safeFailureText,
  safeStoredWarning,
  safeTraceEntry,
} from '../../../common/utilities/stored-failure-text.utility';
import type { Prisma, ResearchRun } from '../../../generated/prisma';

const isJsonObject = (value: unknown): value is Prisma.JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `list` with `change` applied; the same array when nothing changed. */
function changed(
  list: Prisma.JsonArray,
  change: (item: Prisma.JsonValue) => Prisma.JsonValue,
): Prisma.JsonArray {
  const next = list.map(change);
  return next.some((item, index) => item !== list.at(index)) ? next : list;
}

function safeBundle(bundle: Prisma.JsonValue): Prisma.JsonValue {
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
 * text in `errorMessage`, `bundle.warnings` and `trace`. A copy only; the row is untouched, and a
 * run with nothing to replace is returned as it is.
 */
export function toSafeRunView(run: ResearchRun): ResearchRun {
  const errorMessage =
    typeof run.errorMessage === 'string' ? safeFailureText(run.errorMessage) : run.errorMessage;
  const bundle = safeBundle(run.bundle);
  const trace = Array.isArray(run.trace)
    ? changed(run.trace, (entry) => safeTraceEntry(entry))
    : run.trace;
  const same = errorMessage === run.errorMessage && bundle === run.bundle && trace === run.trace;
  return same ? run : { ...run, errorMessage, bundle, trace };
}
