// Deterministic citation checker. No model, no direct network: the caller injects
// `fetchSource`, which in a live run is the PRODUCT's own POST /research/fetch, so
// the checker inherits the product's robots, SSRF and domain rules and never opens
// a page itself.

const CODE_SEGMENT = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/gu;
const MARKER = /\[(\d{1,3}(?:\s*[,;，、\-–]\s*\d{1,3})*)\]/gu;
const LENTICULAR = /【\s*\d{1,3}[^】\n]{0,40}】/gu;
const RANGE = /^(\d{1,3})\s*[-–]\s*(\d{1,3})$/u;
const RANGE_MAX_SPAN = 20;

/** Opening and closing quotation marks. Single quotes are skipped: apostrophes. */
const QUOTE_PAIRS = [
  ['"', '"'],
  ['“', '”'],
  ['„', '“'],
  ['«', '»'],
  ['「', '」'],
  ['『', '』'],
];
export const QUOTE_MIN_CHARS = 20;
export const QUOTE_MIN_WORDS = 4;
export const QUOTE_MIN_UNSPACED_CHARS = 10;
const QUOTE_MAX_CHARS = 600;
const MARKER_WINDOW_AFTER = 160;
const MARKER_WINDOW_BEFORE = 100;
/** The product cuts fetched content here; a quote past the cut cannot be disproved. */
export const PRODUCT_CONTENT_CAP = 32_000;
export const MAX_SOURCES_CHECKED = 8;
export const SNIPPET_SUPPORT_THRESHOLD = 0.5;

export const SourceStatus = Object.freeze({
  REACHABLE: 'REACHABLE',
  ARCHIVED: 'ARCHIVED',
  THIN: 'THIN',
  BLOCKED_BY_POLICY: 'BLOCKED_BY_POLICY',
  UNREACHABLE: 'UNREACHABLE',
  BAD_URL: 'BAD_URL',
  CHECK_FAILED: 'CHECK_FAILED',
  NOT_CHECKED: 'NOT_CHECKED',
});

export const QuoteStatus = Object.freeze({
  VERIFIED: 'VERIFIED',
  NOT_FOUND: 'NOT_FOUND',
  UNVERIFIABLE: 'UNVERIFIABLE',
  TRANSLATED: 'TRANSLATED',
});

/** The text without fenced or inline code, where `[1]` is code, not a citation. */
export function stripCode(text) {
  return String(text ?? '')
    .split(CODE_SEGMENT)
    .map((segment, i) => (i % 2 === 1 ? ' ' : segment))
    .join('');
}

function numbersIn(list) {
  const out = [];
  for (const part of list.split(/[,;，、]/u)) {
    const piece = part.trim();
    const range = RANGE.exec(piece);
    if (range) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (to >= from && to - from <= RANGE_MAX_SPAN) {
        for (let n = from; n <= to; n += 1) out.push(n);
        continue;
      }
      out.push(from, to);
      continue;
    }
    if (/^\d{1,3}$/u.test(piece)) out.push(Number(piece));
  }
  return out;
}

/** `[n]` markers outside code: every occurrence with its position and numbers. */
export function parseMarkers(answer) {
  const text = stripCode(answer);
  const occurrences = [...text.matchAll(MARKER)].map((m) => ({
    index: m.index,
    end: m.index + m[0].length,
    numbers: numbersIn(m[1]),
  }));
  return {
    text,
    occurrences,
    numbers: [...new Set(occurrences.flatMap((o) => o.numbers))].sort((a, b) => a - b),
    lenticular: [...text.matchAll(LENTICULAR)].length,
  };
}

const SCRIPTS = [
  ['arabic', /\p{Script=Arabic}/gu],
  ['latin', /\p{Script=Latin}/gu],
  ['cyrillic', /\p{Script=Cyrillic}/gu],
  ['han', /\p{Script=Han}/gu],
  ['kana', /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ['hangul', /\p{Script=Hangul}/gu],
  ['devanagari', /\p{Script=Devanagari}/gu],
  ['thai', /\p{Script=Thai}/gu],
  ['hebrew', /\p{Script=Hebrew}/gu],
  ['greek', /\p{Script=Greek}/gu],
  ['bengali', /\p{Script=Bengali}/gu],
  ['tamil', /\p{Script=Tamil}/gu],
];

export function dominantScript(text) {
  let best = 'other';
  let bestCount = 0;
  for (const [name, pattern] of SCRIPTS) {
    const count = String(text ?? '').match(pattern)?.length ?? 0;
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  // Japanese mixes kana and Han: any real kana share means Japanese.
  if (best === 'han' && /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'kana';
  return best;
}

/**
 * Comparison form: compatibility-normalised, case-folded, without combining
 * marks, with Arabic letter variants unified, and punctuation as single spaces.
 */
export function normalizeForMatch(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/ـ/gu, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ى/gu, 'ي')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function longEnough(quote) {
  const normalized = normalizeForMatch(quote);
  const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(
    normalized,
  );
  if (unspaced) return normalized.replace(/ /gu, '').length >= QUOTE_MIN_UNSPACED_CHARS;
  return (
    normalized.length >= QUOTE_MIN_CHARS &&
    normalized.split(' ').filter(Boolean).length >= QUOTE_MIN_WORDS
  );
}

/** Quoted passages in the answer (code excluded), linear scan over each quote pair. */
export function extractQuotes(answer) {
  const text = stripCode(answer);
  const found = [];
  const taken = [];
  for (const [open, close] of QUOTE_PAIRS) {
    let from = 0;
    for (;;) {
      const start = text.indexOf(open, from);
      if (start === -1) break;
      const end = text.indexOf(close, start + open.length);
      if (end === -1) break;
      const inner = text.slice(start + open.length, end);
      if (inner.includes('\n\n') || inner.length > QUOTE_MAX_CHARS) {
        from = start + open.length;
        continue;
      }
      from = end + close.length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      if (longEnough(inner)) {
        taken.push([start, end]);
        found.push({ text: inner.trim(), start, end: end + close.length });
      }
    }
  }
  return { text, quotes: found.sort((a, b) => a.start - b.start) };
}

/** The markers that belong to a quote: right after it on its line, else right before it. */
export function attributeQuote(quote, text, occurrences) {
  const lineEnd = text.indexOf('\n', quote.end);
  const afterLimit = Math.min(
    lineEnd === -1 ? text.length : lineEnd,
    quote.end + MARKER_WINDOW_AFTER,
  );
  const after = occurrences.filter((o) => o.index >= quote.end && o.index <= afterLimit);
  if (after.length > 0) return adjacentNumbers(after, text);
  const lineStart = text.lastIndexOf('\n', quote.start) + 1;
  const beforeLimit = Math.max(lineStart, quote.start - MARKER_WINDOW_BEFORE);
  return [
    ...new Set(
      occurrences
        .filter((o) => o.index >= beforeLimit && o.index < quote.start)
        .slice(-1)
        .flatMap((o) => o.numbers),
    ),
  ];
}

/** The first marker and those glued to it: `"…" [1][3]. Other claim [2]` gives 1 and 3. */
function adjacentNumbers(markers, text) {
  const run = [markers[0]];
  for (const next of markers.slice(1)) {
    if (!/^[\s,،、]*$/u.test(text.slice(run.at(-1).end, next.index))) break;
    run.push(next);
  }
  return [...new Set(run.flatMap((o) => o.numbers))];
}

/** Whole words in spaced scripts; Han, kana and Thai have no spaces to anchor on. */
function bounded(part) {
  const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
  const characters = [...part];
  const open = unspaced.test(characters[0]) ? '' : ' ';
  const close = unspaced.test(characters.at(-1)) ? '' : ' ';
  return `${open}${part}${close}`;
}

/** True when the quote (ellipsis splits allowed, in order) is inside the source text. */
export function containsQuote(sourceText, quote) {
  const haystack = ` ${normalizeForMatch(sourceText)} `;
  const parts = String(quote)
    .split(/\.{3}|…|\[\s*…\s*\]|\[\s*\.{3}\s*\]/u)
    .map(normalizeForMatch)
    .filter((p) => p.length > 0);
  if (parts.length === 0) return false;
  let from = 0;
  for (const part of parts) {
    const needle = bounded(part);
    const at = haystack.indexOf(needle, from);
    if (at === -1) return false;
    // The closing space also opens the next part's match.
    from = at + needle.length - (needle.endsWith(' ') ? 1 : 0);
  }
  return true;
}

/**
 * Share of the stored snippet's word shingles found on the page. Search snippets
 * are often stitched or paraphrased, so this is reported, never failed on.
 */
export function snippetSupport(sourceText, snippet) {
  const page = normalizeForMatch(sourceText);
  const words = normalizeForMatch(snippet).split(' ').filter(Boolean);
  const unspaced = words.length < 8 && words.join('').length > 40;
  const units = unspaced ? [...words.join('')] : words;
  const size = unspaced ? 8 : 5;
  const joiner = unspaced ? '' : ' ';
  const haystack = unspaced ? page.replace(/ /gu, '') : page;
  if (units.length < size) return null;
  let hits = 0;
  let total = 0;
  for (let i = 0; i + size <= units.length; i += size) {
    total += 1;
    if (haystack.includes(units.slice(i, i + size).join(joiner))) hits += 1;
  }
  return total === 0 ? null : hits / total;
}

export function isCheckableUrl(url) {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * One answer of the product's fetch route turned into a source verdict.
 * `reply` is `{ ok, status, body }` as client.api returns it.
 */
export function classifyFetchReply(reply) {
  const body = reply?.body ?? null;
  if (reply?.ok && body && typeof body === 'object') {
    const content = String(body.content ?? '');
    if (Number(body.httpStatus) >= 400)
      return { status: SourceStatus.UNREACHABLE, content: '', detail: `http ${body.httpStatus}` };
    if (body.thinContent === true)
      return { status: SourceStatus.THIN, content, detail: 'thin page' };
    if (typeof body.archivedAt === 'string')
      return { status: SourceStatus.ARCHIVED, content, detail: 'archive copy only' };
    return { status: SourceStatus.REACHABLE, content, detail: `http ${body.httpStatus}` };
  }
  const parsed = typeof body === 'string' ? safeJson(body) : body;
  const code = String(parsed?.code ?? '');
  if (/ROBOTS|DOMAIN_POLICY|DOMAIN_BLOCKED/u.test(code))
    return { status: SourceStatus.BLOCKED_BY_POLICY, content: '', detail: code };
  if (code === 'FETCH_FAILED' || code === 'UNSAFE_URL')
    return { status: SourceStatus.UNREACHABLE, content: '', detail: code };
  // A refusal about US (plan, auth, throttle, outage) says nothing about the page.
  return {
    status: SourceStatus.CHECK_FAILED,
    content: '',
    detail: code || `status ${reply?.status ?? '?'}`,
  };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function quoteVerdict(quote, candidates) {
  const reference = candidates.map((c) => `${c.snippet} ${c.content}`).join(' ');
  if (candidates.some((c) => containsQuote(`${c.snippet}\n${c.content}`, quote.text)))
    return QuoteStatus.VERIFIED;
  const readable = candidates.filter(
    (c) => c.status === SourceStatus.REACHABLE || c.status === SourceStatus.ARCHIVED,
  );
  if (reference.trim().length > 0 && dominantScript(quote.text) !== dominantScript(reference))
    return QuoteStatus.TRANSLATED;
  const complete =
    readable.length === candidates.length &&
    readable.length > 0 &&
    readable.every((c) => c.content.length < PRODUCT_CONTENT_CAP);
  return complete ? QuoteStatus.NOT_FOUND : QuoteStatus.UNVERIFIABLE;
}

function selectNumbers(markerNumbers, citations, max) {
  const known = new Set(citations.map((c) => c.index));
  return markerNumbers.filter((n) => known.has(n)).slice(0, max);
}

async function checkSource(citation, fetchSource) {
  const base = {
    index: citation.index,
    url: citation.url,
    snippet: String(citation.snippet ?? ''),
  };
  if (!isCheckableUrl(citation.url))
    return { ...base, status: SourceStatus.BAD_URL, content: '', detail: 'not http(s)' };
  try {
    return { ...base, ...classifyFetchReply(await fetchSource(citation.url)) };
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 120) : 'error';
    return { ...base, status: SourceStatus.CHECK_FAILED, content: '', detail };
  }
}

/**
 * The full deterministic check of one answer.
 * `citations` is the product's stored list `[{index,url,title,snippet}]`: the only
 * numbers the UI can link, so a marker outside it is a dangling citation.
 */
export async function checkCitations({
  answer,
  question = '',
  citations = [],
  fetchSource,
  maxSources = MAX_SOURCES_CHECKED,
}) {
  const markers = parseMarkers(answer);
  const byIndex = new Map(citations.map((c) => [c.index, c]));
  const dangling = markers.numbers.filter((n) => !byIndex.has(n));
  const toCheck = selectNumbers(markers.numbers, citations, maxSources);
  const sources = [];
  // One at a time: gentle on the product and on the cited sites.
  for (const n of toCheck) sources.push(await checkSource(byIndex.get(n), fetchSource));
  const checked = new Map(sources.map((s) => [s.index, s]));

  const { text, quotes } = extractQuotes(answer);
  const asked = normalizeForMatch(question);
  const quoteResults = [];
  for (const quote of quotes) {
    if (asked.length > 0 && asked.includes(normalizeForMatch(quote.text))) continue;
    const attributed = attributeQuote(quote, text, markers.occurrences);
    const named = attributed.map((n) => checked.get(n)).filter(Boolean);
    const candidates = named.length > 0 ? named : sources;
    if (candidates.length === 0) continue;
    quoteResults.push({
      text: quote.text.slice(0, 240),
      attributed,
      status: quoteVerdict(quote, candidates),
    });
  }

  return {
    markers: markers.numbers.length,
    lenticular: markers.lenticular,
    stored: citations.length,
    dangling,
    notChecked: markers.numbers.length - dangling.length - sources.length,
    sources: sources.map((s) => {
      const support =
        s.status === SourceStatus.REACHABLE || s.status === SourceStatus.ARCHIVED
          ? snippetSupport(s.content, s.snippet)
          : null;
      return {
        index: s.index,
        url: s.url,
        status: s.status,
        detail: s.detail,
        snippetSupport: support === null ? null : Math.round(support * 100) / 100,
      };
    }),
    quotes: quoteResults,
    /** Page text kept in memory for the judge only; never written to results. */
    evidence: sources.map((s) => ({ index: s.index, content: s.content })),
  };
}

/** Counts over many checks, for the summary and the comparison report. */
export function aggregateCitations(checks) {
  const totals = {
    cases: 0,
    casesWithMarkers: 0,
    casesAllMarkersLinked: 0,
    markers: 0,
    dangling: 0,
    sourcesChecked: 0,
    reachable: 0,
    archived: 0,
    thin: 0,
    blocked: 0,
    unreachable: 0,
    checkFailed: 0,
    quotes: 0,
    quotesVerified: 0,
    quotesNotFound: 0,
    quotesUnverifiable: 0,
    quotesTranslated: 0,
    snippetsMeasured: 0,
    snippetsSupported: 0,
  };
  const sourceKey = {
    [SourceStatus.REACHABLE]: 'reachable',
    [SourceStatus.ARCHIVED]: 'archived',
    [SourceStatus.THIN]: 'thin',
    [SourceStatus.BLOCKED_BY_POLICY]: 'blocked',
    [SourceStatus.UNREACHABLE]: 'unreachable',
    [SourceStatus.BAD_URL]: 'unreachable',
    [SourceStatus.CHECK_FAILED]: 'checkFailed',
  };
  const quoteKey = {
    [QuoteStatus.VERIFIED]: 'quotesVerified',
    [QuoteStatus.NOT_FOUND]: 'quotesNotFound',
    [QuoteStatus.UNVERIFIABLE]: 'quotesUnverifiable',
    [QuoteStatus.TRANSLATED]: 'quotesTranslated',
  };
  for (const check of checks) {
    if (!check) continue;
    totals.cases += 1;
    if (check.markers > 0) {
      totals.casesWithMarkers += 1;
      if (check.dangling.length === 0) totals.casesAllMarkersLinked += 1;
    }
    totals.markers += check.markers;
    totals.dangling += check.dangling.length;
    for (const s of check.sources) {
      totals.sourcesChecked += 1;
      totals[sourceKey[s.status] ?? 'checkFailed'] += 1;
      if (s.snippetSupport !== null) {
        totals.snippetsMeasured += 1;
        if (s.snippetSupport >= SNIPPET_SUPPORT_THRESHOLD) totals.snippetsSupported += 1;
      }
    }
    for (const q of check.quotes) {
      totals.quotes += 1;
      totals[quoteKey[q.status]] += 1;
    }
  }
  const ratio = (n, d) => (d === 0 ? null : n / d);
  return {
    ...totals,
    markerValidity: ratio(totals.markers - totals.dangling, totals.markers),
    // A page the product may not fetch, or a check that failed on our side, is not a dead link.
    reachability: ratio(
      totals.reachable + totals.archived + totals.thin,
      totals.sourcesChecked - totals.blocked - totals.checkFailed,
    ),
    quoteAccuracy: ratio(totals.quotesVerified, totals.quotesVerified + totals.quotesNotFound),
    snippetSupportRate: ratio(totals.snippetsSupported, totals.snippetsMeasured),
  };
}
