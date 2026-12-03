import {
  safeFailureText,
  safeProviderValidationError,
  safeStoredWarning,
  safeTraceEntry,
} from '../stored-failure-text.utility';

const PAGE = 'https://site.example/a?r=1';
const DRIVER =
  '\nInvalid `prisma.pageCache.upsert()` invocation:\n\nDatabase error. Code: `22021`. Message: `invalid byte sequence`';
const TYPE_ERROR = '(data.data ?? []).map is not a function';
const trail = (steps: string): string =>
  `No fetch strategy could serve ${PAGE} (2 tried: ${steps})`;

describe('safeStoredWarning (old rows at read time)', () => {
  it.each<[string, string]>([
    [
      `Provider Firecrawl failed: ${TYPE_ERROR}`,
      'Provider Firecrawl failed: It could not be processed.',
    ],
    [
      'Provider Firecrawl failed: Firecrawl search failed: HTTP 402',
      'Provider Firecrawl failed: The server answered HTTP 402.',
    ],
    [
      'Provider Google Search failed: The operation was aborted due to timeout',
      'Provider Google Search failed: It did not answer in time.',
    ],
    [`Fetch failed for ${PAGE}: ${DRIVER}`, `Fetch failed for ${PAGE}: It could not be processed.`],
    [
      `Fetch failed for ${PAGE}: Business Exception`,
      `Fetch failed for ${PAGE}: It could not be processed.`,
    ],
    [
      `Fetch failed for ${PAGE}: ${trail('HTTP_PLAIN=FORBIDDEN HTTP 403, ARCHIVE_SNAPSHOT=UNKNOWN_ERROR')}`,
      `Fetch failed for ${PAGE}: The server answered HTTP 403.`,
    ],
    [
      `Fetch failed for ${PAGE}: ${trail('HTTP_PLAIN=FORBIDDEN HTTP 403, ARCHIVE_SNAPSHOT=NOT_FOUND HTTP 404')}`,
      `Fetch failed for ${PAGE}: The server answered HTTP 404.`,
    ],
    [
      `Could not crawl ${PAGE}: ${trail('HTTP_PLAIN=JS_CHALLENGE HTTP 200')}`,
      `Could not crawl ${PAGE}: The site asked for a human check.`,
    ],
    [
      `Could not open the link you provided (${PAGE}): getaddrinfo ENOTFOUND internal-host`,
      `Could not open the link you provided (${PAGE}): It could not be reached.`,
    ],
    [
      `Scrape failed for ${PAGE}: ${TYPE_ERROR}`,
      `Scrape failed for ${PAGE}: It could not be processed.`,
    ],
    [
      `An extra search query failed: Provider Exa failed: ${TYPE_ERROR}`,
      'An extra search query failed: Provider Exa failed: It could not be processed.',
    ],
    [
      'Google results page 2 could not be read: Provider Google Search failed: SerpApi search failed: HTTP 429',
      'Google results page 2 could not be read: Provider Google Search failed: The server answered HTTP 429.',
    ],
    [
      `Extraction stopped: ${TYPE_ERROR} Pages keep the text that was read.`,
      'Extraction stopped: It could not be processed. Pages keep the text that was read.',
    ],
    [
      'Search results were withheld because the returned pages were too weakly matched to the request: "x". Fallback search also failed: connect ECONNREFUSED 10.0.0.1:80',
      'Search results were withheld because the returned pages were too weakly matched to the request: "x". Fallback search also failed: It could not be reached.',
    ],
  ])('rewrites %s', (stored, safe) => {
    expect(safeStoredWarning(stored)).toBe(safe);
    expect(safeStoredWarning(safe)).toBe(safe);
  });

  it.each([
    'Provider Exa skipped: circuit open',
    'Provider Exa skipped: The web search allowance of your plan does not cover this search.',
    'Provider Exa did not answer in time and was left out of this search.',
    'Combined results from 2 providers: Exa.AI, Google Search',
    `Fetch failed for ${PAGE}: FETCH_ROBOTS_DISALLOWED`,
    `Fetch failed for ${PAGE}: Did not finish inside the time limit for fetching pages.`,
    `Could not crawl ${PAGE}: not a valid absolute URL.`,
    'Extraction stopped: the time limit for this run was reached. Pages keep the text that was read.',
    'Extract skipped because there were no fetched evidence items.',
    `scrape(${PAGE}): text_truncated`,
  ])('keeps the fixed warning %s', (stored) => {
    expect(safeStoredWarning(stored)).toBe(stored);
  });
});

describe('safeFailureText (a stored errorMessage)', () => {
  it.each<[string, string]>([
    ['Business Exception', 'It could not be processed.'],
    [DRIVER, 'It could not be processed.'],
    [
      `Provider Firecrawl failed: ${TYPE_ERROR}`,
      'Provider Firecrawl failed: It could not be processed.',
    ],
    ['password authentication failed for user "claw"', 'It could not be processed.'],
    ['connect ECONNRESET 10.1.1.1', 'It could not be reached.'],
  ])('rewrites %s', (stored, safe) => {
    expect(safeFailureText(stored)).toBe(safe);
  });

  it.each([
    'FETCH_ROBOTS_DISALLOWED',
    'SEARCH_FAILED',
    'It did not answer in time.',
    'The server answered HTTP 502.',
    'No sources: it was cancelled.',
    'Provider Exa did not answer in time and was left out of this search.',
    'The web search allowance of your plan does not cover this search.',
  ])('keeps %s', (stored) => {
    expect(safeFailureText(stored)).toBe(stored);
  });
});

describe('safeTraceEntry', () => {
  const entry = (phase: string, status: 'ok' | 'warning' | 'error', message: string | null) => ({
    phase,
    status,
    latencyMs: 1,
    message,
    timestamp: 't',
  });

  it.each<[string, 'warning' | 'error', string, string]>([
    ['run.failed', 'error', TYPE_ERROR, 'It could not be processed.'],
    ['validate', 'warning', DRIVER, 'It could not be processed.'],
    ['scrape:article', 'warning', TYPE_ERROR, 'It could not be processed.'],
    [
      'fetch',
      'warning',
      `${PAGE}: [FAILED] ${DRIVER}`,
      `${PAGE}: [FAILED] It could not be processed.`,
    ],
    ['homepage', 'warning', `${PAGE}: Business Exception`, `${PAGE}: It could not be processed.`],
    [
      'search',
      'warning',
      `3 results from Exa (auto) warnings=Provider Firecrawl failed: ${TYPE_ERROR} | Combined results from 2 providers: Exa, X`,
      '3 results from Exa (auto) warnings=Provider Firecrawl failed: It could not be processed. | Combined results from 2 providers: Exa, X',
    ],
  ])('%s %s never repeats the stored raw text', (phase, status, message, safe) => {
    expect(safeTraceEntry(entry(phase, status, message))).toEqual(entry(phase, status, safe));
  });

  it.each<[string, 'ok' | 'warning', string]>([
    ['fetch.reused', 'ok', `${PAGE}: from thread memory`],
    ['crawl.feed', 'warning', `${PAGE}: not a feed`],
    ['search', 'warning', 'main query: no search provider answered'],
    ['platforms', 'warning', '1/2 platform API calls answered'],
  ])('keeps the fixed %s line', (phase, status, message) => {
    const line = entry(phase, status, message);

    expect(safeTraceEntry(line)).toBe(line);
  });

  it('keeps anything that is not a trace line', () => {
    expect(safeTraceEntry(null)).toBeNull();
    expect(safeTraceEntry('x')).toBe('x');
  });
});

describe('safeProviderValidationError', () => {
  it.each<[string, string]>([
    ['HTTP 401', 'HTTP 401'],
    ['Fallback HTTP 503', 'Fallback HTTP 503'],
    ['Tavily requires apiKey', 'Tavily requires apiKey'],
    [
      'Request URL https://serpapi.example/search.json?api_key=k is not allowed',
      'The address is not allowed.',
    ],
    ['getaddrinfo ENOTFOUND searxng-internal', 'It could not be reached.'],
    [TYPE_ERROR, 'It could not be processed.'],
  ])('maps %s', (raw, safe) => {
    expect(safeProviderValidationError(raw)).toBe(safe);
  });

  it('keeps no error as none', () => {
    expect(safeProviderValidationError(null)).toBeNull();
    expect(safeProviderValidationError(undefined)).toBeNull();
  });
});
