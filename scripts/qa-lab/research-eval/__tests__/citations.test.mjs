import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  aggregateCitations,
  attributeQuote,
  checkCitations,
  classifyFetchReply,
  containsQuote,
  dominantScript,
  extractQuotes,
  normalizeForMatch,
  parseMarkers,
  PRODUCT_CONTENT_CAP,
  QuoteStatus,
  snippetSupport,
  SourceStatus,
} from '../lib/citations.mjs';

const ok = (content, extra = {}) => ({
  ok: true,
  status: 200,
  body: { httpStatus: 200, content, ...extra },
});
const refused = (code, status = 502) => ({
  ok: false,
  status,
  body: JSON.stringify({ statusCode: status, code }),
});
const cite = (index, url, snippet = '') => ({ index, url, title: `t${index}`, snippet });

describe('parseMarkers', () => {
  it('reads single, grouped and ranged markers once each', () => {
    const r = parseMarkers('A [1]. B [2, 4]. C [6-8] and again [1].');
    assert.deepEqual(r.numbers, [1, 2, 4, 6, 7, 8]);
  });

  it('ignores markers inside fenced and inline code', () => {
    const r = parseMarkers('Use `a[3]` or\n```js\nx[7]\n```\nbut cite [2].');
    assert.deepEqual(r.numbers, [2]);
  });

  it('does not expand an absurd range', () => {
    assert.deepEqual(parseMarkers('[1-999]').numbers, [1, 999]);
  });

  it('counts unlinkable lenticular marks', () => {
    assert.equal(parseMarkers('x 【3†L1-L4】 y 【重要】').lenticular, 1);
  });
});

describe('normalizeForMatch and containsQuote', () => {
  const page = 'The Nile is a major north-flowing river in northeastern Africa.';

  it('ignores case, punctuation and spacing', () => {
    assert.ok(containsQuote(page, 'the NILE is a major  north flowing river'));
  });

  it('allows an ellipsis only in the original order', () => {
    assert.ok(containsQuote(page, 'The Nile is a … river in northeastern Africa'));
    assert.ok(!containsQuote(page, 'river in northeastern Africa … The Nile is a'));
  });

  it('refuses text that is not there', () => {
    assert.ok(!containsQuote(page, 'the Nile is the longest river on Earth'));
  });

  it('matches Arabic regardless of harakat, tatweel and alef form', () => {
    assert.ok(
      containsQuote(
        'القَاهِرَة هي عاصمة جمهورية مصر العربية',
        'القاهرة هى عاصـمة'.replace('هى', 'هي'),
      ),
    );
    assert.equal(normalizeForMatch('أإآا'), 'اااا');
  });

  it('matches whole words, not fragments of the first word', () => {
    assert.ok(!containsQuote('concatenation of strings', 'cat'));
  });
});

describe('extractQuotes', () => {
  it('finds long quotes in several quotation styles and skips short ones', () => {
    const { quotes } = extractQuotes(
      'He said "the river flows north through eleven countries" [1], «la ville compte deux millions d’habitants environ» [2], "short one".',
    );
    assert.equal(quotes.length, 2);
  });

  it('accepts unspaced scripts by character count', () => {
    assert.equal(
      extractQuotes('彼は「東京は日本の首都であり最大の都市です」と述べた[1]').quotes.length,
      1,
    );
  });

  it('never reads quotes from code', () => {
    assert.equal(extractQuotes('`"this is a very long string literal in code"`').quotes.length, 0);
  });
});

describe('attributeQuote', () => {
  const run = (answer) => {
    const { text, quotes } = extractQuotes(answer);
    return attributeQuote(quotes[0], text, parseMarkers(answer).occurrences);
  };

  it('takes only the markers adjacent to the quote', () => {
    assert.deepEqual(
      run('"the river flows north through eleven countries" [1][3]. Other claim here [2].'),
      [1, 3],
    );
  });

  it('falls back to the marker before the quote on the same line', () => {
    assert.deepEqual(run('Source [4] says "the river flows north through eleven countries"'), [4]);
  });
});

describe('classifyFetchReply', () => {
  it('separates reachable, archived, thin and dead pages', () => {
    assert.equal(classifyFetchReply(ok('x')).status, SourceStatus.REACHABLE);
    assert.equal(
      classifyFetchReply(ok('x', { archivedAt: '2026-01-01' })).status,
      SourceStatus.ARCHIVED,
    );
    assert.equal(classifyFetchReply(ok('x', { thinContent: true })).status, SourceStatus.THIN);
    assert.equal(classifyFetchReply(ok('x', { httpStatus: 404 })).status, SourceStatus.UNREACHABLE);
    assert.equal(classifyFetchReply(refused('FETCH_FAILED')).status, SourceStatus.UNREACHABLE);
  });

  it('does not call a page dead when the product refused for policy or for us', () => {
    assert.equal(
      classifyFetchReply(refused('FETCH_ROBOTS_DISALLOWED', 403)).status,
      SourceStatus.BLOCKED_BY_POLICY,
    );
    assert.equal(
      classifyFetchReply(refused('PLAN_FEATURE_DISABLED', 403)).status,
      SourceStatus.CHECK_FAILED,
    );
    assert.equal(
      classifyFetchReply({ ok: false, status: 429, body: 'slow down' }).status,
      SourceStatus.CHECK_FAILED,
    );
  });
});

describe('checkCitations', () => {
  const page = 'The Nile flows north through eleven countries before it reaches the sea. '.repeat(
    3,
  );

  it('flags dangling markers, dead links and an invented quote', async () => {
    const fetched = [];
    const result = await checkCitations({
      answer:
        'It "flows north through eleven countries before it reaches the sea" [1]. ' +
        'It "was measured at exactly nine thousand kilometres long" [1]. Dead [2]. Ghost [9].',
      citations: [cite(1, 'https://a.example/nile'), cite(2, 'https://b.example/gone')],
      fetchSource: async (url) => {
        fetched.push(url);
        return url.includes('gone') ? refused('FETCH_FAILED') : ok(page);
      },
    });
    assert.deepEqual(result.dangling, [9]);
    assert.deepEqual(
      result.sources.map((s) => s.status),
      [SourceStatus.REACHABLE, SourceStatus.UNREACHABLE],
    );
    assert.deepEqual(
      result.quotes.map((q) => q.status),
      [QuoteStatus.VERIFIED, QuoteStatus.NOT_FOUND],
    );
    assert.equal(fetched.length, 2);
  });

  it('only fetches addresses the product stored and the answer cites', async () => {
    const fetched = [];
    await checkCitations({
      answer: 'See http://evil.example/leak and [1].',
      citations: [cite(1, 'https://a.example/'), cite(2, 'https://uncited.example/')],
      fetchSource: async (url) => {
        fetched.push(url);
        return ok('text');
      },
    });
    assert.deepEqual(fetched, ['https://a.example/']);
  });

  it('never sends a non-http address to the product', async () => {
    let calls = 0;
    const result = await checkCitations({
      answer: 'a [1] b [2]',
      citations: [cite(1, 'file:///etc/passwd'), cite(2, 'javascript:alert(1)')],
      fetchSource: async () => {
        calls += 1;
        return ok('x');
      },
    });
    assert.equal(calls, 0);
    assert.deepEqual(
      result.sources.map((s) => s.status),
      [SourceStatus.BAD_URL, SourceStatus.BAD_URL],
    );
  });

  it('caps the sources opened per answer', async () => {
    let calls = 0;
    const citations = Array.from({ length: 30 }, (_, i) => cite(i + 1, `https://a.example/${i}`));
    const result = await checkCitations({
      answer: citations.map((c) => `[${c.index}]`).join(' '),
      citations,
      maxSources: 5,
      fetchSource: async () => {
        calls += 1;
        return ok('x');
      },
    });
    assert.equal(calls, 5);
    assert.equal(result.notChecked, 25);
  });

  it('accepts a quote found in the stored snippet when the page changed', async () => {
    const result = await checkCitations({
      answer: '"the council approved the new budget on Tuesday" [1]',
      citations: [cite(1, 'https://a.example/', 'The council approved the new budget on Tuesday.')],
      fetchSource: async () => ok('completely different live text'),
    });
    assert.equal(result.quotes[0].status, QuoteStatus.VERIFIED);
  });

  it('calls a cross-script quote translated, not invented', async () => {
    const result = await checkCitations({
      answer: 'قال "يتدفق النهر شمالا عبر إحدى عشرة دولة" [1]',
      citations: [cite(1, 'https://a.example/', 'The river flows north through eleven countries')],
      fetchSource: async () => ok(page),
    });
    assert.equal(result.quotes[0].status, QuoteStatus.TRANSLATED);
  });

  it('cannot disprove a quote on an unreachable or cut-off page', async () => {
    const quote = '"a sentence that the checker will not be able to find" [1]';
    const cut = await checkCitations({
      answer: quote,
      citations: [cite(1, 'https://a.example/')],
      fetchSource: async () => ok('y'.repeat(PRODUCT_CONTENT_CAP)),
    });
    const dead = await checkCitations({
      answer: quote,
      citations: [cite(1, 'https://a.example/')],
      fetchSource: async () => refused('FETCH_FAILED'),
    });
    assert.equal(cut.quotes[0].status, QuoteStatus.UNVERIFIABLE);
    assert.equal(dead.quotes[0].status, QuoteStatus.UNVERIFIABLE);
  });

  it('does not grade a quotation of the question itself', async () => {
    const result = await checkCitations({
      question: 'What does the phrase the early bird catches the worm mean?',
      answer: '"the early bird catches the worm" means start early [1]',
      citations: [cite(1, 'https://a.example/')],
      fetchSource: async () => ok('unrelated'),
    });
    assert.equal(result.quotes.length, 0);
  });

  it('reports a thrown fetch as our failure', async () => {
    const result = await checkCitations({
      answer: '[1]',
      citations: [cite(1, 'https://a.example/')],
      fetchSource: async () => {
        throw new Error('socket hang up');
      },
    });
    assert.equal(result.sources[0].status, SourceStatus.CHECK_FAILED);
  });
});

describe('snippetSupport and aggregate', () => {
  it('measures the share of the snippet on the page', () => {
    const page = 'one two three four five six seven eight nine ten';
    assert.equal(snippetSupport(page, 'one two three four five six seven eight nine ten'), 1);
    assert.equal(snippetSupport(page, 'one two three four five aa bb cc dd ee'), 0.5);
    assert.equal(snippetSupport(page, 'too short'), null);
  });

  it('names scripts, treating mixed kana and Han as Japanese', () => {
    assert.equal(dominantScript('東京は日本の首都です'), 'kana');
    assert.equal(dominantScript('北京是中国的首都'), 'han');
    assert.equal(dominantScript('Привет мир'), 'cyrillic');
  });

  it('excludes policy blocks and our own failures from reachability', () => {
    const totals = aggregateCitations([
      {
        markers: 4,
        dangling: [4],
        quotes: [{ status: 'VERIFIED' }, { status: 'NOT_FOUND' }, { status: 'TRANSLATED' }],
        sources: [
          { status: 'REACHABLE', snippetSupport: 0.9 },
          { status: 'UNREACHABLE', snippetSupport: null },
          { status: 'BLOCKED_BY_POLICY', snippetSupport: null },
          { status: 'CHECK_FAILED', snippetSupport: null },
        ],
      },
    ]);
    assert.equal(totals.reachability, 0.5);
    assert.equal(totals.markerValidity, 0.75);
    assert.equal(totals.quoteAccuracy, 0.5);
    assert.equal(totals.snippetSupportRate, 1);
  });

  it('returns null rates when there is nothing to measure', () => {
    assert.equal(aggregateCitations([]).reachability, null);
  });
});

describe('hostile answer text stays fast', () => {
  it('handles 200,000 characters of unclosed quotes and brackets in under a second', () => {
    const hostile = `${'"'.repeat(1)}${'[1, '.repeat(20_000)}${'“'.repeat(20_000)}${'`'.repeat(5)}`;
    const started = Date.now();
    parseMarkers(hostile);
    extractQuotes(hostile);
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
  });
});
