import {
  STT_ACCURACY_RULES,
  STT_ARABIC_ONLY_LANGUAGES,
  STT_CONTEXT_CONTROL_PATTERN,
  STT_CONTEXT_MARKDOWN_LINK_PATTERN,
  STT_CONTEXT_MARKUP_PATTERN,
  STT_CONTEXT_TAG_PATTERN,
  STT_CONTEXT_URL_PATTERN,
  STT_CONTEXT_WHITESPACE_PATTERN,
  STT_CONTEXT_WIRE_MAX_CHARS,
  STT_DIALECT_LABELS,
  STT_EXTRA_SUBTAG_PATTERN,
  STT_HARD_LANGUAGES,
  STT_HARD_SCRIPT_PATTERN,
  STT_HARD_SET_ARABIC_ONLY,
  STT_HARD_SET_DIALECT_HEAVY,
  STT_HINTS_PREAMBLE,
  STT_HINTS_SCRIPT_RULE,
  STT_LANGUAGE_HINT_WIRE_MAX_CHARS,
  STT_MAX_EXTRA_SUBTAGS,
  STT_PRIMARY_SUBTAG_PATTERN,
  STT_RECHECK_DRAFT_MAX_CHARS,
  STT_RECHECK_PREAMBLE,
} from '../constants/stt-accuracy.constants';
import {
  type SttHintFields,
  type SttHintInput,
  type SttLanguageProfile,
} from '../types/stt-accuracy.types';

/**
 * The background text a sender gave, made safe to show a model as DATA: links, mail addresses and markup
 * removed, control and format characters removed, whitespace folded, cut to `maxChars` code points.
 * `undefined` when nothing is left or `maxChars` is 0. Never logged.
 */
export function cleanSttContext(raw: string | undefined, maxChars: number): string | undefined {
  if (raw === undefined || maxChars <= 0) {
    return undefined;
  }
  const folded = raw
    .replaceAll(STT_CONTEXT_MARKDOWN_LINK_PATTERN, '$1')
    .replaceAll(STT_CONTEXT_TAG_PATTERN, ' ')
    .replaceAll(STT_CONTEXT_URL_PATTERN, ' ')
    .replaceAll(STT_CONTEXT_CONTROL_PATTERN, '')
    .replaceAll(STT_CONTEXT_MARKUP_PATTERN, ' ')
    .replaceAll(STT_CONTEXT_WHITESPACE_PATTERN, ' ')
    .trim();
  // Code points, so a cut never splits a surrogate pair.
  const cut = [...folded].slice(0, maxChars).join('').trim();
  return cut.length > 0 ? cut : undefined;
}

/** The tag as a well-formed BCP-47 shape, or `undefined` (anything else is never sent to a model). */
export function normaliseLanguageHint(raw: string | undefined): string | undefined {
  const text = raw?.trim() ?? '';
  return isLanguageTag(text) ? text : undefined;
}

function isLanguageTag(text: string): boolean {
  if (text.length > STT_LANGUAGE_HINT_WIRE_MAX_CHARS) return false;
  const [primary = '', ...extra] = text.split('-');
  return (
    STT_PRIMARY_SUBTAG_PATTERN.test(primary) &&
    extra.length <= STT_MAX_EXTRA_SUBTAGS &&
    extra.every((subtag) => STT_EXTRA_SUBTAG_PATTERN.test(subtag))
  );
}

/** `ar-EG` -> `Egyptian Arabic`; a tag outside the table falls back to the platform's own language names. */
export function dialectLabelOf(tag: string | undefined): string | undefined {
  const normalised = normaliseLanguageHint(tag);
  if (normalised === undefined) {
    return undefined;
  }
  const lower = normalised.toLowerCase();
  const known = STT_DIALECT_LABELS.get(lower) ?? STT_DIALECT_LABELS.get(lower.split('-')[0] ?? '');
  if (known !== undefined) {
    return known;
  }
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(normalised);
    return name === undefined || name === normalised ? undefined : name;
  } catch {
    return undefined;
  }
}

/** The primary subtag, lower case (`pt-BR` -> `pt`). */
export function primaryLanguageOf(tag: string | undefined): string | undefined {
  return normaliseLanguageHint(tag)?.split('-')[0]?.toLowerCase();
}

/** `ar-EG` -> `ar` when it is a two-letter ISO 639-1 subtag (OpenAI's `language`), else undefined. */
export function isoLanguageOf(tag: string | undefined): string | undefined {
  const primary = primaryLanguageOf(tag);
  return primary?.length === 2 ? primary : undefined;
}

function hardMembersOf(hardLanguageSet: string): readonly string[] {
  if (hardLanguageSet === STT_HARD_SET_ARABIC_ONLY) return STT_ARABIC_ONLY_LANGUAGES;
  if (hardLanguageSet === STT_HARD_SET_DIALECT_HEAVY) return STT_HARD_LANGUAGES;
  return [];
}

/**
 * What the language of a recording is believed to be, from the hint first and the script of the
 * context second. `isHard` is true for a low-resource or dialect-heavy language under the chosen set.
 */
export function resolveSttLanguageProfile(
  input: { languageHint?: string | undefined; context?: string | undefined },
  hardLanguageSet: string,
): SttLanguageProfile {
  const tag = normaliseLanguageHint(input.languageHint);
  const primary = primaryLanguageOf(tag);
  const fromScript = primary === undefined && STT_HARD_SCRIPT_PATTERN.test(input.context ?? '');
  const members = hardMembersOf(hardLanguageSet);
  const isHard =
    primary === undefined
      ? fromScript && hardLanguageSet === STT_HARD_SET_DIALECT_HEAVY
      : members.includes(primary);
  return {
    tag,
    primary,
    label: dialectLabelOf(tag),
    isHard,
  };
}

/** The hint block that follows an instruction: empty when there is neither a language nor a context. */
function hintBlock(profile: SttLanguageProfile, context: string | undefined): string[] {
  if (profile.tag === undefined && context === undefined) {
    return [];
  }
  const language =
    profile.tag === undefined
      ? []
      : [
          `<language_hint>${profile.label === undefined ? profile.tag : `${profile.label} (${profile.tag})`}, possibly mixed with English words</language_hint>`,
        ];
  return [
    STT_HINTS_PREAMBLE,
    ...language,
    ...(context === undefined ? [] : [`<background>${context}</background>`]),
    STT_HINTS_SCRIPT_RULE,
  ];
}

/**
 * The instruction of an upload or a video track: the base instruction, the standing rules and, when
 * there is a hint, the language line and the cleaned background as tagged DATA.
 */
export function buildSttInstruction(
  base: string,
  hints: SttHintInput & { profile: SttLanguageProfile },
): string {
  return [base, STT_ACCURACY_RULES, ...hintBlock(hints.profile, hints.context)].join(' ');
}

/** The second-pass instruction: the same one, then the draft as DATA and what to change. */
export function buildRecheckInstruction(
  firstPassInstruction: string,
  draft: string,
  riskyTokens: readonly string[],
): string | undefined {
  if (draft.length === 0 || draft.length > STT_RECHECK_DRAFT_MAX_CHARS) {
    return undefined;
  }
  // The draft is model output about user audio: tags and control characters cannot be forged around it.
  const safeDraft = draft.replaceAll(STT_CONTEXT_CONTROL_PATTERN, '').replaceAll(/[<>]/gu, ' ');
  const watch =
    riskyTokens.length === 0
      ? []
      : [
          `Check these words first: ${riskyTokens.slice(0, 20).join(' | ').replaceAll(/[<>]/gu, ' ')}.`,
        ];
  return [firstPassInstruction, STT_RECHECK_PREAMBLE, ...watch, `<draft>${safeDraft}</draft>`].join(
    ' ',
  );
}

/**
 * The hint fields of a job message: the tag when well formed, the context cleaned to the wire ceiling.
 * An uploader who sent nothing yields an empty object, so the message is byte-identical to the old one.
 */
export function sttHintFields(hints: SttHintInput | undefined): SttHintFields {
  const language = normaliseLanguageHint(hints?.languageHint);
  const context = cleanSttContext(hints?.context, STT_CONTEXT_WIRE_MAX_CHARS);
  return {
    ...(language === undefined ? {} : { sttLanguageHint: language }),
    ...(context === undefined ? {} : { sttContext: context }),
  };
}

/** The speech hints of an upload request as the pipeline takes them, `undefined` when the sender gave none. */
export function toSttHintInput(wire: {
  sttLanguageHint?: string | undefined;
  sttContext?: string | undefined;
}): SttHintInput | undefined {
  return wire.sttLanguageHint === undefined && wire.sttContext === undefined
    ? undefined
    : { languageHint: wire.sttLanguageHint, context: wire.sttContext };
}
