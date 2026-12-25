import { IncidentSanitizerFlag } from '../../incidents/enums/incident-sanitizer-flag.enum';
import { IncidentQuarantineReason } from '../../incidents/enums/incident-stored.enum';
import {
  CARRIAGE_RETURN_LINE_FEED,
  CONTROL_CHARACTERS,
  CONTROL_ESCAPES,
  TRAILING_LONE_SURROGATE,
} from '../constants/incident-sanitizer.constants';
import type { SanitizerDraft, SanitizerFieldLimits } from '../types/incident-sanitizer.types';
import { removeEncodedText } from './encoded-text.utility';
import { stripInvisible, stripMarkup, stripTerminalSequences } from './hidden-content.utility';
import {
  reducePosixPaths,
  reduceWindowsPaths,
  removeContactDetails,
  removeEmails,
  removeUrls,
} from './place-reduction.utility';
import { asksForAction, countForeignLines } from './report-content.utility';
import { redactOpaqueRuns, redactSecrets } from './secret-redaction.utility';

function escapeControl(character: string): string {
  const code = character.charCodeAt(0).toString(16).padStart(4, '0');
  return CONTROL_ESCAPES.get(character) ?? `\\u${code}`;
}

/** Rewrites the text and records `flag` when that changed anything. */
function rewrite(
  draft: SanitizerDraft,
  flag: IncidentSanitizerFlag,
  change: (text: string) => string,
): boolean {
  const next = change(draft.text);
  if (next === draft.text) return false;
  draft.text = next;
  draft.flags.add(flag);
  return true;
}

function removeForeignContent(draft: SanitizerDraft): void {
  const lines = countForeignLines(draft.text);
  if (lines === 0) return;
  draft.text = `[CONTENT ${String(lines)} lines]`;
  draft.reasons.add(IncidentQuarantineReason.CODE_OR_PROMPT_CONTENT);
}

function redactValues(draft: SanitizerDraft): void {
  rewrite(draft, IncidentSanitizerFlag.SECRET_REDACTED, redactSecrets);
  if (rewrite(draft, IncidentSanitizerFlag.ENCODED_BLOB, removeEncodedText)) {
    draft.reasons.add(IncidentQuarantineReason.ENCODED_BLOB);
  }
  rewrite(draft, IncidentSanitizerFlag.SECRET_REDACTED, redactOpaqueRuns);
}

function redactPlaces(draft: SanitizerDraft): void {
  rewrite(draft, IncidentSanitizerFlag.PATH_REDUCED, reduceWindowsPaths);
  rewrite(draft, IncidentSanitizerFlag.URL_REMOVED, removeUrls);
  rewrite(draft, IncidentSanitizerFlag.SECRET_REDACTED, removeEmails);
  rewrite(draft, IncidentSanitizerFlag.SECRET_REDACTED, removeContactDetails);
  rewrite(draft, IncidentSanitizerFlag.PATH_REDUCED, reducePosixPaths);
}

function escapeControls(draft: SanitizerDraft, kept: ReadonlySet<string>): void {
  rewrite(draft, IncidentSanitizerFlag.CONTROL_ESCAPED, (text) =>
    text.replace(CONTROL_CHARACTERS, (character) =>
      kept.has(character) ? character : escapeControl(character),
    ),
  );
}

/**
 * The order matters. Unseen characters go first, so no later step can be split by one. The request check then reads
 * the whole visible text, hidden sections included, before anything is cut from it. Credentials go before places, or a
 * path rule could cut a key in half. Escaping makes text longer, so the length cap is last.
 */
export function sanitizeField(text: string, limits: SanitizerFieldLimits): SanitizerDraft {
  const draft: SanitizerDraft = {
    text: text.normalize('NFC').replace(CARRIAGE_RETURN_LINE_FEED, '\n'),
    flags: new Set(),
    reasons: new Set(),
  };
  stripInvisible(draft);
  stripTerminalSequences(draft);
  if (asksForAction(draft.text)) draft.reasons.add(IncidentQuarantineReason.ACTION_REQUEST);
  stripMarkup(draft);
  removeForeignContent(draft);
  redactValues(draft);
  redactPlaces(draft);
  escapeControls(draft, limits.keptControls);
  draft.text = draft.text.slice(0, limits.maxLength).replace(TRAILING_LONE_SURROGATE, '');
  return draft;
}
