import {
  DASH_RUN,
  HEX_KEY_RUN,
  OPAQUE_RUN,
  OPAQUE_RUN_CLASSES,
  PRIVATE_KEY_BEGIN,
  PRIVATE_KEY_END,
  REDACTED_MARK,
  SECRET_RULES,
  WEB_TOKEN_RUN,
  WEB_TOKEN_START,
} from '../constants/incident-sanitizer.constants';

/** Where the block that starts before `from` stops. With no end line the rest of the text may be the key. */
function privateKeyEnd(text: string, from: number): number {
  const end = text.indexOf(PRIVATE_KEY_END, from);
  if (end < 0) return text.length;
  const close = text.indexOf(DASH_RUN, end + PRIVATE_KEY_END.length);
  return close < 0 ? text.length : close + DASH_RUN.length;
}

function redactPrivateKeys(text: string): string {
  let result = '';
  let rest = text;
  let match = PRIVATE_KEY_BEGIN.exec(rest);
  while (match !== null) {
    result += `${rest.slice(0, match.index)}${REDACTED_MARK}`;
    rest = rest.slice(privateKeyEnd(rest, match.index + match[0].length));
    match = PRIVATE_KEY_BEGIN.exec(rest);
  }
  return result + rest;
}

/** Everything from the first token start to the end of the run: a dotted tail belongs to the token. */
function redactWebTokensIn(run: string): string {
  const start = run.indexOf(WEB_TOKEN_START);
  return start >= 0 && run.includes('.', start) ? `${run.slice(0, start)}${REDACTED_MARK}` : run;
}

/**
 * Credentials with a known shape or a telling name. The client redacts first; this is the server's own pass for a
 * client that did not. A shape nobody listed can still get through, which is why text is also length-capped and expires.
 */
export function redactSecrets(text: string): string {
  return SECRET_RULES.reduce(
    (current, rule) => current.replace(rule.pattern, rule.replacement),
    redactPrivateKeys(text).replace(WEB_TOKEN_RUN, redactWebTokensIn),
  );
}

/** Long hex and long mixed runs with no known shape. Runs after the encoded-text check, which wants to see them first. */
export function redactOpaqueRuns(text: string): string {
  return text
    .replace(HEX_KEY_RUN, REDACTED_MARK)
    .replace(OPAQUE_RUN, (run) =>
      OPAQUE_RUN_CLASSES.every((characters) => characters.test(run)) ? REDACTED_MARK : run,
    );
}

export function containsSecret(text: string): boolean {
  return redactSecrets(text) !== text;
}
