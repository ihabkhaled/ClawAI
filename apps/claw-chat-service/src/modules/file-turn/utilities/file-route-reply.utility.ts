import {
  FileAction,
  type FileFormat,
  type FileOp,
  FileOpType,
  FilePasswordMode,
} from '@claw/shared-types';

import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { FILE_OP_NAMES } from '../constants/file-op-names.constants';
import { FILE_ROUTE_REPLIES } from '../constants/file-route-replies.constants';
import {
  LAST_OPS,
  MEDIA_NOTE_KEYS,
  SECONDS_PER_HOUR,
  SECONDS_PER_MINUTE,
} from '../constants/file-route.constants';
import type {
  FileOpNames,
  FileRouteReplies,
  FileRouteReplyKey,
} from '../types/file-route-reply.types';
import type { FileTransformResult } from '../types/file-transform.types';
import type { FileRef } from '../types/file-turn.types';

export function routeText(
  key: FileRouteReplyKey,
  locale: ConfirmationLocale,
  values: Readonly<Record<string, string>> = {},
): string {
  const replies: FileRouteReplies = Reflect.get(FILE_ROUTE_REPLIES, locale);
  const template: string = Reflect.get(replies, key);
  const given = new Map(Object.entries(values));
  return template.replaceAll(/\{(\w+)\}/gu, (whole, name: string) => given.get(name) ?? whole);
}

/** The media notes of a result: only the codes this chat knows how to say. */
function mediaNotes(
  result: FileTransformResult & { ok: true },
  locale: ConfirmationLocale,
): string[] {
  const codes: unknown = result.info?.['notes'];
  const given = Array.isArray(codes) ? new Set<unknown>(codes) : new Set<unknown>();
  return MEDIA_NOTE_KEYS.filter((key) => given.has(key)).map((key) => routeText(key, locale));
}

/** What the user has to know about a file that was made: inputs left out, numbers to check. */
export function resultNotes(result: FileTransformResult, locale: ConfirmationLocale): string[] {
  if (!result.ok) {
    return [];
  }
  const { count = 0, places = [] } = result.info?.ocr?.numbersToCheck ?? {};
  // Cells are named left to right, inside a sentence that runs the other way too.
  const shown = places.map((place) => `\u2066${place}\u2069`);
  const where = [...shown, ...(count > places.length ? ['…'] : [])].join(', ');
  return [
    ...result.missed.map(({ name }) => routeText('missed', locale, { name })),
    ...(count > 0
      ? [routeText('checkNumbers', locale, { count: String(count), places: where })]
      : []),
    ...mediaNotes(result, locale),
  ];
}

/** The operations in the user's own words, never by their code. */
export function opNames(ops: readonly FileOpType[], locale: ConfirmationLocale): string {
  const names: FileOpNames = Reflect.get(FILE_OP_NAMES, locale);
  return [...new Set(ops)].map((op) => String(Reflect.get(names, op))).join(', ');
}

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / SECONDS_PER_HOUR);
  const minutes = Math.floor((whole % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const parts = hours > 0 ? [hours, minutes] : [minutes];
  return [...parts, whole % SECONDS_PER_MINUTE]
    .map((part, index) => (index === 0 ? String(part) : String(part).padStart(2, '0')))
    .join(':');
}

/** " (0:05–0:30)": the part that is left. "Cut the first 10 seconds" is said of both. */
function partLeft(op: FileOp): string {
  if (op.type !== FileOpType.TRIM) {
    return '';
  }
  const end = op.endSec === undefined ? '…' : clock(op.endSec);
  return ` (\u2066${clock(op.startSec ?? 0)}–${end}\u2069)`;
}

/** What is done to the file besides its type, for the sentence under it. */
export function changesNote(
  ops: readonly FileOp[],
  action: FileAction,
  locale: ConfirmationLocale,
): string[] {
  // What a writer follows in something new is no change to a file.
  const told = action === FileAction.CREATE ? ops.filter((op) => LAST_OPS.has(op.type)) : ops;
  const isUnlock = (op: FileOp): boolean =>
    op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.REMOVE;
  const names = [
    ...(told.some(isUnlock) ? [routeText('unlocked', locale)] : []),
    told
      .filter((op) => !isUnlock(op))
      .map((op) => opNames([op.type], locale) + partLeft(op))
      .filter((name, index, all) => all.indexOf(name) === index)
      .join(', '),
  ].filter((name) => name !== '');
  return names.length === 0 ? [] : [routeText('changes', locale, { what: names.join(', ') })];
}

export function refNames(refs: readonly FileRef[]): string {
  return refs.map((ref) => ref.name).join(', ');
}

export function formatName(format: FileFormat): string {
  return format.toUpperCase();
}
