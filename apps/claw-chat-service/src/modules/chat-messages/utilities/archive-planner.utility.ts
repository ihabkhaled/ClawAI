import { ArchiveOutputFormat } from '@claw/shared-types';

import { ArchiveTurnAction } from '../../../common/enums';
import { firstToLastBraceSpan } from '../../../common/utilities/brace-span.utility';
import {
  ARCHIVE_PLANNER_MESSAGE_MAX_CHARS,
  ARCHIVE_SECRET_PREFIX,
} from '../constants/archive-turn.constants';
import {
  ARCHIVE_EXTRACT_PATTERNS,
  ARCHIVE_NAMED_FORMAT_PATTERNS,
  ARCHIVE_NEW_LOCK_PATTERN,
  ARCHIVE_NO_NEW_PASSWORD,
  ARCHIVE_PROTECT_PATTERNS,
  ARCHIVE_REPACK_PATTERNS,
  ARCHIVE_SAME_PASSWORD_PATTERNS,
  ARCHIVE_TARGET_FORMAT_PATTERNS,
  ARCHIVE_WINDOWS_PATTERNS,
  NOT_THE_SAME_AFTER,
  NOT_THE_SAME_BEFORE,
} from '../constants/archive-planner.constants';
import type {
  ArchiveNewPassword,
  ArchivePlan,
  ArchivePlannerInput,
} from '../types/archive-turn.types';

/** Passwords are already masked: the planner never sees one. */
export function buildArchivePlannerPrompt(input: ArchivePlannerInput): string {
  const clip = (text: string): string => text.slice(0, ARCHIVE_PLANNER_MESSAGE_MAX_CHARS);
  const earlier = input.earlier.map((text) => `- ${clip(text)}`).join('\n');
  return [
    'A chat has an uploaded archive. Decide what the LATEST message asks to be done with it.',
    `Archive name: ${input.filename}`,
    `Password protected: ${input.locked ? 'yes' : 'no'}`,
    `Attached to the latest message: ${input.attachedNow ? 'yes' : 'no'}`,
    `Result of the previous archive step: ${input.previousResult ?? 'none'}`,
    'Passwords are hidden and written as SECRET_1, SECRET_2, ...',
    `Earlier user messages, newest first:\n${earlier === '' ? '- none' : earlier}`,
    `LATEST message:\n"""${clip(input.latest)}"""`,
    'Answer with one JSON object only: {"action": "READ" | "EXTRACT" | "REPACKAGE" | "NONE", "newPassword": "SECRET_n" | "SAME" | "UNSPECIFIED" | "REMOVE" | null, "format": "ZIP" | "7Z" | "OTHER" | null, "windowsCompatible": true | false}',
    'action EXTRACT: the files themselves are wanted back (extract, unzip, "give me the files").',
    'action REPACKAGE: a new archive is wanted (make it .zip, .7z or .rar, convert, compress again, add a password).',
    'action READ: a question about the contents, a new document made from the contents (summary, report, table), or a password given with no other request.',
    'action NONE: the latest message is about something else.',
    'format is the format the user wants for the NEW file: OTHER for rar, tar or anything else; null when none is named. The name of the uploaded archive is not a request.',
    'windowsCompatible is true only when the user wants a zip that Windows Explorer itself can open.',
    'newPassword is only about the NEW archive: the SECRET it must be protected with; SAME for "the same password as the original"; UNSPECIFIED when protection is asked for but no password is given; REMOVE when it must have none ("without a password", "remove the password"); null when the message says nothing about it.',
    'A follow-up such as "try again" or "now" repeats the earlier request.',
    'When the previous step asked for the archive password and the latest message gives it, keep the action of the earlier request.',
    'The password that answers that question opens the archive: it is never the newPassword.',
    'When the previous step asked for the new password and the latest message gives it, action is REPACKAGE, newPassword is that SECRET and format stays as before.',
    'When the previous step said a format or a password cannot be used and the latest message picks ZIP or 7Z, action is REPACKAGE and the password request stays as before.',
  ].join('\n');
}

export function parseArchivePlan(raw: string): ArchivePlan | null {
  const object = firstToLastBraceSpan(raw);
  if (object === null) {
    return null;
  }
  try {
    const parsed = JSON.parse(object) as Record<string, unknown>;
    const action = Object.values(ArchiveTurnAction).find((value) => value === parsed['action']);
    return action === undefined
      ? null
      : {
          action,
          newPassword: toNewPassword(parsed['newPassword']),
          ...formatChoice(toFormat(parsed['format']), parsed['windowsCompatible'] === true),
        };
  } catch {
    return null;
  }
}

/** Only when no planner model answered (rule 67): the plain words. */
export function fallbackArchivePlan(
  latest: string,
  locked: boolean,
  candidateCount: number,
  clearCount = 0,
): ArchivePlan {
  const newPassword = fallbackNewPassword(latest, clearCount);
  const format = targetFormatOf(latest);
  const choice = formatChoice(format, matchesAny(ARCHIVE_WINDOWS_PATTERNS, latest));
  if (format !== undefined || matchesAny(ARCHIVE_REPACK_PATTERNS, latest)) {
    return { action: ArchiveTurnAction.REPACKAGE, newPassword, ...choice };
  }
  if (matchesAny(ARCHIVE_EXTRACT_PATTERNS, latest)) {
    // "unzip with password X" of a locked archive says how to open it, not how to hand it back.
    const opens = locked && newPassword.kind !== 'SAME' && !ARCHIVE_NEW_LOCK_PATTERN.test(latest);
    return {
      action: ArchiveTurnAction.EXTRACT,
      newPassword: opens ? ARCHIVE_NO_NEW_PASSWORD : newPassword,
      ...choice,
    };
  }
  const action = locked && candidateCount > 0 ? ArchiveTurnAction.READ : ArchiveTurnAction.NONE;
  return { action, newPassword: ARCHIVE_NO_NEW_PASSWORD };
}

/** The format a message asks the new file to be, when it says. */
export function targetFormatOf(text: string): ArchiveOutputFormat | undefined {
  return ARCHIVE_TARGET_FORMAT_PATTERNS.find(([, patterns]) => matchesAny(patterns, text))?.[0];
}

/** A format named on its own, as an answer to "which one?". */
export function namedFormatOf(text: string): ArchiveOutputFormat | undefined {
  return ARCHIVE_NAMED_FORMAT_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0];
}

function formatChoice(
  format: ArchiveOutputFormat | undefined,
  windowsCompatible: boolean,
): Pick<ArchivePlan, 'format' | 'windowsCompatible'> {
  return {
    ...(format === undefined ? {} : { format }),
    ...(windowsCompatible ? { windowsCompatible } : {}),
  };
}

function toFormat(value: unknown): ArchiveOutputFormat | undefined {
  if (typeof value !== 'string' || value === '' || value === 'null') {
    return undefined;
  }
  const name = value.toUpperCase();
  if (name === 'ZIP') {
    return ArchiveOutputFormat.ZIP;
  }
  return name === '7Z' || name === ArchiveOutputFormat.SEVEN_ZIP
    ? ArchiveOutputFormat.SEVEN_ZIP
    : ArchiveOutputFormat.UNSUPPORTED;
}

/** "The same password" in the user's own words, and not "not the same one". */
export function saysSamePassword(text: string): boolean {
  return ARCHIVE_SAME_PASSWORD_PATTERNS.some((pattern) => {
    const said = pattern.exec(text);
    return (
      said !== null &&
      !NOT_THE_SAME_BEFORE.test(text.slice(0, said.index)) &&
      !NOT_THE_SAME_AFTER.test(text.slice(said.index + said[0].length))
    );
  });
}

function matchesAny(patterns: readonly RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function fallbackNewPassword(latest: string, clearCount: number): ArchiveNewPassword {
  if (saysSamePassword(latest)) {
    return { kind: 'SAME' };
  }
  if (!matchesAny(ARCHIVE_PROTECT_PATTERNS, latest)) {
    return ARCHIVE_NO_NEW_PASSWORD;
  }
  return clearCount > 0 ? { kind: 'CANDIDATE', index: 0 } : { kind: 'UNSPECIFIED' };
}

function toNewPassword(value: unknown): ArchiveNewPassword {
  if (typeof value !== 'string' || value === '' || value === 'null') {
    return ARCHIVE_NO_NEW_PASSWORD;
  }
  if (value === 'SAME') {
    return { kind: 'SAME' };
  }
  if (value === 'REMOVE') {
    return { kind: 'REMOVED' };
  }
  const number = value.startsWith(ARCHIVE_SECRET_PREFIX)
    ? Number(value.slice(ARCHIVE_SECRET_PREFIX.length))
    : Number.NaN;
  // Anything else the model wrote still means "protect it": never an open ZIP by mistake.
  return Number.isInteger(number) && number > 0
    ? { kind: 'CANDIDATE', index: number - 1 }
    : { kind: 'UNSPECIFIED' };
}
