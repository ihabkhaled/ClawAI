import { OutputOrigin } from '../output-origin.enum';
import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';
import {
  PLACEHOLDER_PATTERNS,
  TEMPLATE_REQUEST_WORDS,
  WRITER_CANNOT_MARKER,
} from '../verify.constants';
import type { ExpectedOutput, OutputFacts, VerifyLimits } from '../verify.types';
import { normalizeText } from './text.utility';

const CUT_OFF_REASONS: ReadonlySet<string> = new Set(['length', 'max_tokens', 'max_output_tokens']);
const MARKER_LINES = 3; // invariant(math): a title may sit above the marker
const ECHO_MIN_LENGTH = 24; // invariant(math): a short request inside a short answer is normal
const ECHO_SHARE = 0.8; // invariant(math): "mostly the request"
// Zero-width and direction marks are not something a person sees.
const VISIBLE_CHARACTER = /[^\s\p{Cc}\p{Cf}]/u;
const REASON_PATTERN = /^[a-z][a-z_]{0,39}$/iu;

function assertNotRefused(text: string): void {
  const lines = text
    .split('\n')
    .map((line) => line.replace(/^[\s#>*_`"'-]+/u, ''))
    .filter((line) => line.length > 0)
    .slice(0, MARKER_LINES);
  const marked = lines.find((line) => line.startsWith(WRITER_CANNOT_MARKER));
  if (marked !== undefined) {
    const reason = marked.slice(WRITER_CANNOT_MARKER.length).trim().split(/\s/u)[0] ?? '';
    throw failed(VerifyCheck.REFUSED, REASON_PATTERN.test(reason) ? { reason } : {});
  }
  if (/^\s*<(?:think|thinking|reasoning)>/iu.test(text)) {
    throw failed(VerifyCheck.REASONING);
  }
}

function assertNotEcho(text: string, expected: ExpectedOutput): void {
  if (expected.userSuppliedText === true || expected.requestText === undefined) {
    return;
  }
  const request = normalizeText(expected.requestText);
  // A deck repeats its title on every slide; a repeated line is not more content.
  const output = normalizeText([...new Set(text.split('\n'))].join('\n'));
  if (request.length === 0 || output.length === 0) {
    return;
  }
  const mostly =
    request.length >= ECHO_MIN_LENGTH &&
    output.includes(request) &&
    request.length / output.length >= ECHO_SHARE;
  if (output === request || mostly) {
    throw failed(VerifyCheck.ECHO);
  }
}

function assertNoPlaceholder(text: string, expected: ExpectedOutput): void {
  if (expected.allowPlaceholders === true) {
    return;
  }
  const request = normalizeText(expected.requestText ?? '');
  if (TEMPLATE_REQUEST_WORDS.some((word) => request.includes(word))) {
    return;
  }
  // Code is allowed its own braces and angle brackets.
  const prose = text.split('```').filter((_part, index) => index % 2 === 0);
  if (prose.some((part) => PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(part)))) {
    throw failed(VerifyCheck.PLACEHOLDER);
  }
}

/** Layer 2: not empty, not cut off, not a refusal, not the request, not a blank to fill in. */
export function assertSubstance(
  facts: OutputFacts,
  expected: ExpectedOutput,
  limits: VerifyLimits,
): void {
  const written = expected.origin === OutputOrigin.WRITER;
  if (written && CUT_OFF_REASONS.has(expected.finishReason?.toLowerCase() ?? '')) {
    throw failed(VerifyCheck.TRUNCATED);
  }
  // No minimum length: "OK" is a fine file. A scan or a picture is content without text.
  if (!VISIBLE_CHARACTER.test(facts.text) && !facts.hasVisual) {
    throw failed(VerifyCheck.EMPTY);
  }
  if (!written) {
    return;
  }
  assertNotRefused(facts.text);
  if (limits.echoCheckEnabled) {
    assertNotEcho(facts.text, expected);
  }
  if (limits.placeholderCheckEnabled) {
    assertNoPlaceholder(facts.text, expected);
  }
}
