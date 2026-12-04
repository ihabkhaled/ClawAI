import { withoutLinksOrMarkup } from '../../../../common/utilities/plain-text.utility';
import { sanitizeStreamText } from '../../../processing/utilities/stream-prompt.utility';
import { HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS } from '../../contracts/constants/highlight-limits.constants';
import {
  HIGHLIGHT_ANGLE_PATTERN,
  HIGHLIGHT_CONTROL_PATTERN,
  HIGHLIGHT_FORMAT_PATTERN,
  HIGHLIGHT_HOST_LABEL_PATTERN,
  HIGHLIGHT_HOST_SEPARATOR_PATTERN,
  HIGHLIGHT_IPV4_LABELS,
  HIGHLIGHT_KEPT_FORMAT_CHARS,
  HIGHLIGHT_NUMERIC_LABEL_PATTERN,
  HIGHLIGHT_RUN_EDGE_CHARS,
  HIGHLIGHT_SPACE_RUN_PATTERN,
  HIGHLIGHT_TLD_PATTERN,
  HIGHLIGHT_UNTRUSTED_SCAN_SLACK_CHARS,
  HIGHLIGHT_URL_RUN_MAX_CHARS,
  HIGHLIGHT_URL_RUN_PATTERN,
  HIGHLIGHT_WEB_TLDS,
} from '../constants/highlight-untrusted-text.constants';

/** Cuts to `maxChars` UTF-16 units without leaving half of a surrogate pair. */
export function cutHighlightText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, Math.max(0, maxChars));
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** Index scans, not a regex: an anchored `[.]+$` is quadratic on a long run of dots. */
function trimRunEdges(run: string): string {
  let start = 0;
  let end = run.length;
  while (start < end && HIGHLIGHT_RUN_EDGE_CHARS.includes(run.charAt(start))) start += 1;
  while (end > start && HIGHLIGHT_RUN_EDGE_CHARS.includes(run.charAt(end - 1))) end -= 1;
  return run.slice(start, end);
}

/** One piece of a run read as a host name: labels, then an ending a web address uses. */
function isWebHost(host: string, hasPath: boolean, hasPort: boolean): boolean {
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every((label) => HIGHLIGHT_HOST_LABEL_PATTERN.test(label))) {
    return false;
  }
  if (labels.every((label) => HIGHLIGHT_NUMERIC_LABEL_PATTERN.test(label))) {
    return labels.length === HIGHLIGHT_IPV4_LABELS && (hasPath || hasPort);
  }
  const ending = labels.at(-1) ?? '';
  return (
    HIGHLIGHT_TLD_PATTERN.test(ending) && (hasPath || HIGHLIGHT_WEB_TLDS.has(ending.toLowerCase()))
  );
}

/** `evil.com`, `evil.example/path` or `10.0.0.1/x`: a web address with no scheme and no `www.`. */
export function isBareHighlightLink(run: string): boolean {
  const trimmed = trimRunEdges(run);
  if (trimmed.length > HIGHLIGHT_URL_RUN_MAX_CHARS) {
    return trimmed.includes('.') && trimmed.includes('/');
  }
  const slash = trimmed.indexOf('/');
  const beforePath = slash === -1 ? trimmed : trimmed.slice(0, slash);
  const hasPath = slash !== -1 && slash < trimmed.length - 1;
  const hasPort = beforePath.includes(':');
  return beforePath
    .split(HIGHLIGHT_HOST_SEPARATOR_PATTERN)
    .some((piece) => isWebHost(trimRunEdges(piece), hasPath, hasPort));
}

function withoutBareLinks(text: string): string {
  return text.replaceAll(HIGHLIGHT_URL_RUN_PATTERN, (run) =>
    isBareHighlightLink(run) ? ' ' : run,
  );
}

/**
 * Untrusted text made safe to store and to put inside a data block: bounded BEFORE any scan, one
 * line, no invisible or control characters, no link (bare domains too), no markup and no data-block
 * delimiter. The result passes `carriesLinkOrMarkup`.
 */
export function cleanHighlightText(raw: string, maxChars: number): string {
  const cap = maxChars + HIGHLIGHT_UNTRUSTED_SCAN_SLACK_CHARS;
  // NFKC can grow a string many times, so it is cut again afterwards.
  const normal = cutHighlightText(cutHighlightText(raw, cap).normalize('NFKC'), cap)
    .replaceAll(HIGHLIGHT_FORMAT_PATTERN, (char) =>
      HIGHLIGHT_KEPT_FORMAT_CHARS.has(char) ? char : '',
    )
    .replaceAll(HIGHLIGHT_CONTROL_PATTERN, ' ');
  const stripped = sanitizeStreamText(withoutBareLinks(withoutLinksOrMarkup(normal)));
  const oneLine = withoutLinksOrMarkup(stripped).replaceAll(HIGHLIGHT_SPACE_RUN_PATTERN, ' ');
  return cutHighlightText(oneLine.trim(), maxChars).trim();
}

/**
 * The user's wording request (ADR-270). It sits OUTSIDE the data block of a prompt, so beyond
 * `cleanHighlightText` it also loses every angle bracket: it can neither open nor close a block.
 */
export function cleanHighlightStyle(raw: string | null | undefined): string {
  return cleanHighlightText(raw ?? '', HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS)
    .replaceAll(HIGHLIGHT_ANGLE_PATTERN, '')
    .trim();
}
