// Turns one HTTP answer into a probe outcome. Pure: no I/O.
import { extractLinkTags, extractMeta, extractTitle, htmlToText } from './extract.mjs';

const CHALLENGE_MARKERS = [
  'just a moment',
  'checking your browser',
  'cf-chl',
  'attention required',
  'verify you are human',
  'are you a robot',
  'enable javascript and cookies',
  'px-captcha',
  'datadome',
  'g-recaptcha',
  'hcaptcha',
  'access denied',
  'request blocked',
  'unusual traffic',
  'ddos protection',
  'security check',
  'pardon our interruption',
  'please complete the security check',
];
const DEAD_CODES = new Set([
  'ENOTFOUND',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'TIMEOUT',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);
const STATUS_BLOCKS = {
  401: 'auth_required',
  403: 'forbidden',
  407: 'auth_required',
  429: 'rate_limited',
  451: 'legal_unavailable',
};

export function looksLikeChallenge(text, status) {
  const sample = text.slice(0, 20_000).toLowerCase();
  return (
    CHALLENGE_MARKERS.some((marker) => sample.includes(marker)) &&
    (status === 503 || status === 403 || sample.length < 4000)
  );
}

/**
 * @returns {{ outcome: string, reason: string|null, text: string, textChars: number, title: string|null, meta: object }}
 * outcome: READ | THIN | BLOCKED | ROBOTS | NOT_FOUND | DEAD | ERROR
 */
export function classifyAnswer(result, minChars) {
  const empty = { text: '', textChars: 0, title: null, meta: {} };
  if (result.error !== null && result.error !== undefined) {
    const code = result.error.code;
    if (code === 'ROBOTS_DISALLOWED' || code === 'ROBOTS_UNREACHABLE') {
      return {
        ...empty,
        outcome: 'ROBOTS',
        reason: code === 'ROBOTS_DISALLOWED' ? 'robots_disallowed' : 'robots_unreachable',
      };
    }
    if (code === 'HOST_BLOCKED') {
      return {
        ...empty,
        outcome: 'BLOCKED',
        reason: result.status === 429 ? 'rate_limited' : 'host_blocked',
      };
    }
    if (code === 'EPRIVATE' || code === 'BAD_URL') {
      return { ...empty, outcome: 'ERROR', reason: 'refused_address' };
    }
    if (DEAD_CODES.has(code) || /^(CERT|ERR_TLS|DEPTH|UNABLE|SELF_SIGNED)/u.test(code ?? '')) {
      return { ...empty, outcome: 'DEAD', reason: String(code).toLowerCase() };
    }
    return { ...empty, outcome: 'ERROR', reason: String(code ?? 'error').toLowerCase() };
  }
  const { status } = result;
  if (STATUS_BLOCKS[status] !== undefined) {
    const challenge = status !== 429 && looksLikeChallenge(result.body, status);
    return {
      ...empty,
      outcome: 'BLOCKED',
      reason: challenge ? 'challenge_page' : STATUS_BLOCKS[status],
    };
  }
  if (status === 404 || status === 410) {
    return { ...empty, outcome: 'NOT_FOUND', reason: `http_${status}` };
  }
  const isHtml = /html/u.test(result.contentType);
  const plain = isHtml ? htmlToText(result.body) : result.body;
  const text = status >= 200 && status < 300 ? plain : result.body.slice(0, 20_000);
  if (looksLikeChallenge(plain, status)) {
    return { ...empty, outcome: 'BLOCKED', reason: 'challenge_page' };
  }
  if (status >= 400) {
    return {
      ...empty,
      outcome: status >= 500 ? 'ERROR' : 'BLOCKED',
      reason: status >= 500 ? 'server_error' : `http_${status}`,
    };
  }
  if (status < 200 || status >= 300) {
    return { ...empty, outcome: 'ERROR', reason: `http_${status}` };
  }
  if (result.bodySkipped === true) {
    return { ...empty, outcome: 'ERROR', reason: 'not_text' };
  }
  const meta = isHtml ? extractMeta(result.body) : {};
  const title = isHtml ? extractTitle(result.body) : null;
  const textChars = text.trim().length;
  const thinReason = result.truncated ? 'body_over_size_cap' : 'thin_page';
  return {
    outcome: textChars >= minChars ? 'READ' : 'THIN',
    reason: textChars >= minChars ? null : thinReason,
    text,
    textChars,
    title,
    meta,
  };
}

/** True when a page, even without enough text, carries a title or Open Graph data a link preview could use. */
export function hasPreviewMetadata(classified, html) {
  if (classified.title !== null && classified.title !== '') {
    return true;
  }
  return (
    Boolean(classified.meta['og:title']) ||
    (html !== undefined && extractLinkTags(html).some((link) => link.type.includes('oembed')))
  );
}
