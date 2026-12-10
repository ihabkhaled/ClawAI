import { HttpError } from '../alerting/http/http-error';
import { TAMPER_SOURCE } from '../explorer/severity.constants';
import { redactText } from '../explorer/export-redact';
import {
  BULK_ACK_MAX_IDS,
  NOTE_MAX_LENGTH,
  PATH_PREFIX_MAX_LENGTH,
  REASON_MAX_LENGTH,
  RESOLUTIONS,
  SNOOZE_MAX_MINUTES,
  SNOOZE_MIN_MINUTES,
  SOURCE_MAX_LENGTH,
  SUPPRESSION_MAX_DAYS,
} from './triage.constants';
import type { NewSuppression, Resolution } from './triage.types';

/** Alert and rule ids are UUIDs. */
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND_PATTERN = /^[a-z0-9][a-z0-9+_-]{0,99}$/;

function invalid(message: string): HttpError {
  return new HttpError(400, 'VALIDATION_ERROR', message);
}

export function parseId(value: unknown): string {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) throw invalid('Invalid id');
  return value;
}

/** A plain object holding only the named fields: anything else, operators included, is refused. */
function fields(body: unknown, allowed: readonly string[]): Map<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid('A JSON object is required');
  }
  const entries = Object.entries(body);
  if (entries.some(([key]) => !allowed.includes(key))) throw invalid('Unknown field');
  return new Map(entries);
}

function text(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string') throw invalid(`${name} must be text`);
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.length > max) {
    throw invalid(`${name} must be 1 to ${String(max)} characters`);
  }
  return trimmed;
}

/** Free text is stored redacted, and still within its cap. */
const freeText = (value: unknown, name: string, max: number): string =>
  redactText(text(value, name, max)).slice(0, max);

function integer(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw invalid(`${name} must be a whole number from ${String(min)} to ${String(max)}`);
  }
  return value;
}

export function parseNote(body: unknown): string {
  return freeText(fields(body, ['text']).get('text'), 'text', NOTE_MAX_LENGTH);
}

export function parseSnooze(body: unknown): number {
  const minutes = fields(body, ['minutes']).get('minutes');
  return integer(minutes, 'minutes', SNOOZE_MIN_MINUTES, SNOOZE_MAX_MINUTES);
}

export function parseResolve(body: unknown): { resolution: Resolution; reason: string } {
  const input = fields(body, ['resolution', 'reason']);
  const resolution = RESOLUTIONS.find((value) => value === input.get('resolution'));
  if (resolution === undefined) {
    throw invalid(`resolution must be one of ${RESOLUTIONS.join(', ')}`);
  }
  return { resolution, reason: freeText(input.get('reason'), 'reason', REASON_MAX_LENGTH) };
}

export function parseBulkAck(body: unknown): string[] {
  const ids = fields(body, ['ids']).get('ids');
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > BULK_ACK_MAX_IDS) {
    throw invalid(`ids must list 1 to ${String(BULK_ACK_MAX_IDS)} alert ids`);
  }
  return [...new Set(ids.map(parseId))];
}

/** An absent, null or empty optional field means "any". */
function optionalText(value: unknown, name: string, max: number): string | null {
  return value === undefined || value === null || value === '' ? null : text(value, name, max);
}

export function parseSuppression(body: unknown): NewSuppression {
  const input = fields(body, ['kind', 'source', 'pathPrefix', 'reason', 'days']);
  const kind = input.get('kind');
  if (typeof kind !== 'string' || !KIND_PATTERN.test(kind)) throw invalid('Invalid kind');
  const source = optionalText(input.get('source'), 'source', SOURCE_MAX_LENGTH);
  if (source === TAMPER_SOURCE) throw invalid('Tamper signals cannot be suppressed');
  const pathPrefix = optionalText(input.get('pathPrefix'), 'pathPrefix', PATH_PREFIX_MAX_LENGTH);
  if (pathPrefix !== null && !pathPrefix.startsWith('/')) {
    throw invalid('pathPrefix must start with /');
  }
  return {
    kind,
    source,
    pathPrefix,
    reason: freeText(input.get('reason'), 'reason', REASON_MAX_LENGTH),
    days: integer(input.get('days'), 'days', 1, SUPPRESSION_MAX_DAYS),
  };
}
