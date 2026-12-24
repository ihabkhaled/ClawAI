import { IncidentSanitizerFlag } from '../../incidents/enums/incident-sanitizer-flag.enum';
import { IncidentQuarantineReason } from '../../incidents/enums/incident-stored.enum';
import {
  ANSI_SEQUENCE_TAIL,
  BIDI_CONTROL,
  BIDI_REORDERING,
  ESCAPE_CHARACTER,
  HIDDEN_SECTIONS,
  HIDING_MARKUP,
  INVISIBLE_CHARACTERS,
  INVISIBLE_QUARANTINE_COUNT,
  PLAIN_TAG,
  REMOVED_MARK,
  SMUGGLING_CHARACTER,
} from '../constants/incident-sanitizer.constants';
import type { SanitizerDraft } from '../types/incident-sanitizer.types';

/** Takes out every character a reader cannot see, so what is checked next is what a person would read. */
export function stripInvisible(draft: SanitizerDraft): void {
  const found = draft.text.match(INVISIBLE_CHARACTERS) ?? [];
  if (found.length === 0) return;

  const bidi = found.filter((character) => BIDI_CONTROL.test(character));
  if (bidi.length > 0) draft.flags.add(IncidentSanitizerFlag.BIDI_REMOVED);
  if (bidi.length < found.length) draft.flags.add(IncidentSanitizerFlag.ZERO_WIDTH_REMOVED);

  const hidesText =
    found.length >= INVISIBLE_QUARANTINE_COUNT ||
    BIDI_REORDERING.test(draft.text) ||
    SMUGGLING_CHARACTER.test(draft.text);
  if (hidesText) draft.reasons.add(IncidentQuarantineReason.HIDDEN_CONTENT);
  draft.text = draft.text.replace(INVISIBLE_CHARACTERS, '');
}

/** Terminal colours can sit in the middle of a key name and hide it from the redaction patterns. */
export function stripTerminalSequences(draft: SanitizerDraft): void {
  if (!draft.text.includes(ESCAPE_CHARACTER)) return;
  const [head = '', ...parts] = draft.text.split(ESCAPE_CHARACTER);
  draft.text = head + parts.map((part) => part.replace(ANSI_SEQUENCE_TAIL, '')).join('');
  draft.flags.add(IncidentSanitizerFlag.CONTROL_ESCAPED);
}

/** Cuts each `open ... close` section. The mark left behind stops the two sides from joining into a new one. */
function cutSections(text: string, open: string, close: string): string {
  let result = '';
  let from = 0;
  let start = text.indexOf(open);
  while (start >= 0) {
    result += text.slice(from, start) + REMOVED_MARK;
    const end = text.indexOf(close, start + open.length);
    from = end < 0 ? text.length : end + close.length;
    start = text.indexOf(open, from);
  }
  return result + text.slice(from);
}

/** Comments, hidden elements and the parts of markdown a rendered page does not show. */
export function stripMarkup(draft: SanitizerDraft): void {
  const withoutSections = HIDDEN_SECTIONS.reduce(
    (text, section) => cutSections(text, section.open, section.close),
    draft.text,
  );
  const withoutHidden = HIDING_MARKUP.reduce(
    (text, pattern) => text.replace(pattern, REMOVED_MARK),
    withoutSections,
  );
  if (withoutHidden !== draft.text) {
    draft.reasons.add(IncidentQuarantineReason.HIDDEN_CONTENT);
  }

  const visible = withoutHidden.replace(PLAIN_TAG, REMOVED_MARK);
  if (visible !== draft.text) draft.flags.add(IncidentSanitizerFlag.MARKUP_FOUND);
  draft.text = visible;
}
