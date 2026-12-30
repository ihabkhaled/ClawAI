import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { RESEARCH_GENERIC_WARNING_KEY } from '@/constants/research-warning.constants';
import {
  describeResearchWarning,
  describeResearchWarnings,
} from '@/utilities/research-warning.utility';

import { cpuMs } from './cpu-time.fixtures';

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}${JSON.stringify(params)}`;

const URL_A = 'https://www.gurufocus.com/news/2621134/intel?r=4bf0';
const OLD_TRAIL = `No fetch strategy could serve ${URL_A} (6 tried: FIRECRAWL=UNKNOWN_ERROR, HTTP_PLAIN=FORBIDDEN HTTP 403, CRAWL4AI=UNKNOWN_ERROR, READER_PROXY=JS_CHALLENGE HTTP 200, ARCHIVE_SNAPSHOT=UNKNOWN_ERROR)`;
const n = 'researchNotice';

describe('describeResearchWarning', () => {
  it.each<[string, string, string | null]>([
    [
      'Provider Firecrawl failed: Firecrawl search failed: HTTP 402',
      `${n}.search.sourceFailed`,
      null,
    ],
    ['Provider Exa failed: It could not be processed.', `${n}.search.sourceFailed`, null],
    [
      'Provider Exa did not answer in time and was left out of this search.',
      `${n}.search.sourceSlow`,
      null,
    ],
    ['Provider Exa skipped: circuit open', `${n}.search.sourceSkipped`, null],
    [
      'Provider Exa skipped: The web search allowance of your plan does not cover this search.',
      `${n}.search.planLimit`,
      null,
    ],
    [
      'Combined results from 3 providers: Exa.AI, Google Search, Ollama Web Search',
      `${n}.search.combined{"count":"3"}`,
      null,
    ],
    [`Fetch failed for ${URL_A}: ${OLD_TRAIL}`, `${n}.page.humanCheck`, URL_A],
    [`Fetch failed for ${URL_A}: FETCH_ROBOTS_DISALLOWED`, `${n}.page.robots`, URL_A],
    [`Fetch failed for ${URL_A}: The server answered HTTP 404.`, `${n}.page.notFound`, URL_A],
    [`Fetch failed for ${URL_A}: The server answered HTTP 403.`, `${n}.page.refused`, URL_A],
    [`Fetch failed for ${URL_A}: The server answered HTTP 503.`, `${n}.page.siteError`, URL_A],
    [`Fetch failed for ${URL_A}: HTTP 429`, `${n}.page.busy`, URL_A],
    [`Fetch failed for ${URL_A}: TIMEOUT`, `${n}.page.timeout`, URL_A],
    [`Fetch failed for ${URL_A}: BLOCKED_SSRF`, `${n}.page.notAllowed`, URL_A],
    [`Fetch failed for ${URL_A}: It could not be reached.`, `${n}.page.unreachable`, URL_A],
    [`Fetch failed for ${URL_A}: UNKNOWN_ERROR`, `${n}.page.unread`, URL_A],
    [
      `Could not open the link you provided (${URL_A}): It is too large to read.`,
      `${n}.page.tooLarge`,
      URL_A,
    ],
    [`Could not crawl ${URL_A}: It did not answer in time.`, `${n}.page.timeout`, URL_A],
    [`Could not crawl ${URL_A}: not a valid absolute URL.`, `${n}.page.notAllowed`, URL_A],
    [`Scrape failed for ${URL_A}: It could not be processed.`, `${n}.page.extractFailed`, URL_A],
    [`scrape(${URL_A}): text_truncated`, `${n}.page.shortened`, URL_A],
    [
      `The link you provided (${URL_A}) returned only a page shell even after rendering; its content was not readable and may require sign-in.`,
      `${n}.page.shell`,
      URL_A,
    ],
    [
      `Prompt-injection patterns detected in ${URL_A}: ignore_previous`,
      `${n}.page.injection`,
      URL_A,
    ],
    [`Redacted 2 secret-pattern match(es) in ${URL_A}`, `${n}.page.secrets`, URL_A],
    [
      'The web search did not answer in time (a search provider timed out); the run continued without search results.',
      'research.searchTimedOut',
      null,
    ],
    [
      'The web search failed (no search provider answered); the run continued without search results.',
      'research.searchFailed',
      null,
    ],
    [
      'The search query was shortened to 400 characters; your full message was still used for everything else.',
      `${n}.search.queryShortened`,
      null,
    ],
    [
      'The main search query was skipped in this follow-up round: no search provider is enabled for query expansion.',
      `${n}.search.mainSkipped`,
      null,
    ],
    [
      'Extra search queries were skipped: no search provider is enabled for query expansion.',
      `${n}.search.extraSkipped`,
      null,
    ],
    ['An extra search query failed: SEARCH_FAILED', `${n}.search.extraFailed`, null],
    ['Google results page 2 could not be read: HTTP 402', `${n}.search.resultsPageUnread`, null],
    [
      'A research platform did not answer: arXiv (UNKNOWN_ERROR).',
      `${n}.search.platformSilent`,
      null,
    ],
    [
      'Ollama Web: Search results were withheld because the returned pages were too weakly matched to the request: "x".',
      `${n}.search.weakResults`,
      null,
    ],
    [
      'The request contained 2 link(s) (https://a.example, https://b.example) that were NOT opened: this run is search-only. Choose a mode that fetches pages to read them.',
      `${n}.search.linksNotOpened`,
      null,
    ],
    ['Crawl requested but the message contained no URL to crawl.', `${n}.search.crawlNoUrl`, null],
    [
      '3 page(s) skipped: disallowed by robots.txt.',
      `${n}.search.robotsSkipped{"count":"3"}`,
      null,
    ],
    [
      'Extract skipped because there were no fetched evidence items.',
      `${n}.search.extractSkipped`,
      null,
    ],
    [
      'Extraction stopped: the time limit for this run was reached. Pages keep the text that was read.',
      `${n}.search.extractTimeUp`,
      null,
    ],
    [
      'Extraction stopped: The web extraction allowance of your plan does not cover this page. Pages keep the text that was read.',
      `${n}.search.extractStopped`,
      null,
    ],
    [
      'Evidence truncated to 20 items (had 34)',
      `${n}.search.truncated{"count":"20","total":"34"}`,
      null,
    ],
    [
      'Evidence check: a.example, b.example carry the same text. Count them as one source, not as separate confirmations.',
      `${n}.check.copies`,
      'a.example, b.example',
    ],
    [
      'Evidence check: sources appear to report different figures on one point (a.example: 24.1%; b.example: 31.5%). If they measure the same thing, tell the user they disagree and cite each; do not silently pick one.',
      `${n}.check.figures`,
      'a.example: 24.1%; b.example: 31.5%',
    ],
    [
      'Evidence check: a model comparing the sources thinks a.example and b.example may say opposite things on one point. This was not checked by code: read both sources, and if they really disagree, tell the user and cite each.',
      `${n}.check.models`,
      'a.example, b.example',
    ],
    [
      'The audio or video you linked from a.example was transcribed by speech-to-text (61 seconds). An automatic transcript can contain mistakes.',
      `${n}.speech.transcribed`,
      'a.example',
    ],
    [
      'The audio or video you linked from a.example was transcribed by speech-to-text (61 seconds). An automatic transcript can contain mistakes. Only the first part of the transcript fits.',
      `${n}.speech.transcribedPart`,
      'a.example',
    ],
    [
      "The audio or video you linked from a.example: its transcription did not finish within this research run's time limit. The transcript is not part of this answer; ask again in a minute to use it (it is kept for one hour).",
      `${n}.speech.pending`,
      'a.example',
    ],
    [
      "The audio or video you linked from a.example was not transcribed: this month's research transcription minutes are used up. To have it read anyway, attach the file.",
      `${n}.speech.limit`,
      'a.example',
    ],
    [
      'The audio or video you linked from a.example was not transcribed: transcription is not available right now. Try again later.',
      `${n}.speech.unavailable`,
      'a.example',
    ],
    [
      "The audio or video you linked from a.example was not transcribed: the site's robots.txt does not allow this download (or could not be read).",
      `${n}.speech.site`,
      'a.example',
    ],
    [
      'The audio or video you linked from a.example was not transcribed: no speech was heard in it.',
      `${n}.speech.file`,
      'a.example',
    ],
    [
      'Research transcribes only one linked audio or video file per run; the other linked files were not read.',
      `${n}.speech.oneFile`,
      null,
    ],
    [
      'Research depth was limited to level 3: your plan allows research up to this depth.',
      `${n}.depth.limited{"level":"3"} ${n}.depth.planCap`,
      null,
    ],
    [
      'Background research ran 4 searches and read 9 pages; it ended because it reached its time limit. At most 40 sources are kept here.',
      `${n}.deep.summary{"queries":"4","pages":"9"} deepResearch.stop.timeCap`,
      null,
    ],
    [
      'No sources: the search providers stopped answering.',
      `${n}.deep.noSources deepResearch.stop.providersUnavailable`,
      null,
    ],
    ['NO_ENABLED_PROVIDER', `${n}.codes.noProvider`, null],
    ['UNKNOWN_ERROR', `${n}.page.unread`, null],
    ['FETCH_ROBOTS_DISALLOWED', `${n}.page.robots`, null],
    ['It could not be reached.', `${n}.page.unreachable`, null],
    ['research.searchTimedOut', 'research.searchTimedOut', null],
    ['research.searchFailed: Provider said HTTP 500', 'research.searchFailed', null],
  ])('maps a stored text to a fixed sentence: %s', (stored, text, detail) => {
    expect(describeResearchWarning(stored, t)).toEqual({ text, detail });
  });

  it.each([
    'Invalid `prisma.pageCache.upsert()` invocation: Database error. Code: `22021`',
    'connect ECONNREFUSED 10.0.0.4:443',
    'Business Exception',
    'SOME_NEW_CODE',
    'research.platform slug=arxiv ok=false',
    'A sentence a newer server wrote.',
  ])('never shows an unknown server text: %s', (raw) => {
    expect(describeResearchWarning(raw, t)).toEqual({
      text: RESEARCH_GENERIC_WARNING_KEY,
      detail: null,
    });
  });

  it('never takes an address that is not a web address as the detail', () => {
    expect(describeResearchWarning('Fetch failed for javascript:alert(1): TIMEOUT', t).detail).toBe(
      null,
    );
  });

  it('says one thing once', () => {
    expect(
      describeResearchWarnings(
        ['Provider Exa failed: HTTP 402', 'Provider Tavily failed: HTTP 500'],
        t,
      ),
    ).toHaveLength(1);
  });

  it('stays fast on a very long hostile text', () => {
    const hostile = `Fetch failed for ${'a:'.repeat(100_000)} ${'HTTP '.repeat(20_000)}`;
    const started = cpuMs();
    describeResearchWarning(hostile, t);
    expect(cpuMs() - started).toBeLessThan(500);
  });

  it('has a sentence for every research-service error code', () => {
    const source = readFileSync(
      join(process.cwd(), '../claw-research-service/src/common/enums/research-error-code.enum.ts'),
      'utf8',
    );
    const codes = [...source.matchAll(/= '([A-Z_]+)'/gu)].map((match) => match[1] ?? '');
    expect(codes.length).toBeGreaterThan(30);
    // Raised and caught inside a Deep research job; it never reaches a client.
    const unmapped = codes.filter(
      (code) =>
        code !== 'JOB_MONEY_REFUSED' &&
        describeResearchWarning(code, t).text === RESEARCH_GENERIC_WARNING_KEY,
    );
    expect(unmapped).toEqual([]);
  });
});
