import { isDeepStrictEqual } from 'node:util';

import { GENERIC_FORBIDDEN_NAMES } from '../constants/generic-http.constants';
import { readGenericPath } from './generic-http-path.utility';
import type { ProviderCorrection } from '../seeds/search-provider-corrections';

/** What a correction would write to a row. */
export type CorrectedRow = { publicConfig: Record<string, unknown>; timeoutMs: number };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Sets an existing own property by dotted path on a copy; false when any step is missing or forbidden. */
function setPath(root: Record<string, unknown>, path: string, value: unknown): boolean {
  const names = path.split('.');
  const last = names.pop() as string;
  let node: Record<string, unknown> | null = root;
  for (const name of names) {
    node =
      GENERIC_FORBIDDEN_NAMES.has(name) || node === null ? null : record(Reflect.get(node, name));
  }
  return node === null || GENERIC_FORBIDDEN_NAMES.has(last) || !Object.hasOwn(node, last)
    ? false
    : Reflect.set(node, last, value);
}

/**
 * The row after a correction, or null when the correction does not apply: any named field that no longer equals its
 * old value exactly (an admin edited it, or it was already corrected) leaves the whole row alone. The input is
 * never changed.
 */
export function correctedRow(
  row: { publicConfig: unknown; timeoutMs: number },
  correction: ProviderCorrection,
): CorrectedRow | null {
  const config = record(row.publicConfig);
  if (config === null || (correction.config === undefined && correction.timeoutMs === undefined)) {
    return null;
  }
  if (correction.timeoutMs !== undefined && row.timeoutMs !== correction.timeoutMs.from) {
    return null;
  }
  for (const edit of correction.config ?? []) {
    if (!isDeepStrictEqual(readGenericPath(config, edit.path), edit.from)) {
      return null;
    }
  }
  const next = structuredClone(config);
  for (const edit of correction.config ?? []) {
    if (!setPath(next, edit.path, edit.to)) {
      return null;
    }
  }
  return { publicConfig: next, timeoutMs: correction.timeoutMs?.to ?? row.timeoutMs };
}
