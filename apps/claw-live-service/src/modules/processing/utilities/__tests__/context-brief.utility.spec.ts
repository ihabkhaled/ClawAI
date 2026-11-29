import {
  citedFacts,
  fallbackQueries,
  mergeKeywords,
  readableTitle,
  renderContextBody,
  transcriptWindows,
} from '../context-brief.utility';

describe('transcriptWindows', () => {
  it('splits the speech into windows no longer than the limit', () => {
    const windows = transcriptWindows(['aaaa', 'bbbb', 'cccc'], 9, 12);

    expect(windows).toEqual(['aaaa bbbb', 'cccc']);
  });

  it('samples the whole video evenly when there are too many windows', () => {
    const lines = Array.from({ length: 10 }, (_, index) => `line${String(index)}`);

    const windows = transcriptWindows(lines, 5, 3);

    expect(windows).toEqual(['line0', 'line4', 'line9']);
  });
});

// Owner 2026-11-29: research with hundreds of keywords.
describe('mergeKeywords', () => {
  it('keeps one spelling per keyword and ranks the repeated ones first', () => {
    const merged = mergeKeywords(
      [['Cairo', 'GPU', 'Node.js'], ['gpu', ' cairo ', 'Rust'], ['GPU']],
      10,
    );

    expect(merged).toEqual(['GPU', 'Cairo', 'Node.js', 'Rust']);
  });

  it('drops empty, over-long and link-like entries, and keeps at most the limit', () => {
    const many = Array.from({ length: 400 }, (_, index) => `term ${String(index)}`);

    const unsafe = ['https://x.test', 'www.evil.test/pay', '[pay](evil)', '<b>x</b>'];
    const merged = mergeKeywords([[' ', 'x'.repeat(200), ...unsafe, ...many]], 300);

    expect(merged).toHaveLength(300);
    expect(merged[0]).toBe('term 0');
  });
});

describe('fallbackQueries', () => {
  it('searches the title, then the keywords in groups, within the query budget', () => {
    const queries = fallbackQueries('Launch', ['a', 'b', 'c', 'd', 'e', 'f'], 3);

    expect(queries).toEqual(['Launch', 'Launch a b c d', 'Launch e f']);
  });
});

describe('readableTitle', () => {
  it('reads harmless entities and leaves angle brackets encoded', () => {
    expect(readableTitle(' A &amp; &quot;B&quot; &lt;b&gt; &#39;c&#39; ')).toBe(
      `A & "B" &lt;b&gt; 'c'`,
    );
  });
});

describe('citedFacts', () => {
  it('keeps only facts backed by a real source, with only real source numbers', () => {
    const facts = citedFacts(
      [
        { text: 'backed', sources: [2, 9, 2] },
        { text: 'unbacked', sources: [7] },
        { text: 'bare', sources: [] },
      ],
      3,
    );

    expect(facts).toEqual([{ text: 'backed', sources: [2] }]);
  });
});

describe('renderContextBody', () => {
  const brief = {
    topic: 'A product launch.',
    context: 'The company announced a chip.',
    explanation: [{ term: 'GPU', text: 'A graphics processor.' }],
    facts: [{ text: 'It ships in May.', sources: [1] }],
  };
  const sources = [{ title: 'Press release', host: 'example.com', excerpt: 'ships in May' }];

  it('writes topic, background, terms, cited facts, sources and every keyword', () => {
    const body = renderContextBody(brief, ['GPU', 'Cairo'], sources, 'en');

    expect(body).toContain('Topic\nA product launch.');
    expect(body).toContain('Background\nThe company announced a chip.');
    expect(body).toContain('• GPU: A graphics processor.');
    expect(body).toContain('• It ships in May. [1]');
    expect(body).toContain('1. Press release (example.com)');
    expect(body).toContain('Keywords researched (2)\nGPU, Cairo');
  });

  it('keeps one section per heading when a text has blank lines', () => {
    const body = renderContextBody(
      {
        ...brief,
        context: ['First paragraph.', '', '', 'Second paragraph.'].join('\n'),
        explanation: [],
        facts: [],
      },
      [],
      [],
      'en',
    );

    expect(body).toContain(['Background', 'First paragraph.', 'Second paragraph.'].join('\n'));
  });

  it('uses the viewer language and leaves out empty sections', () => {
    const body = renderContextBody({ ...brief, explanation: [], facts: [] }, ['x'], [], 'ar');

    expect(body).toContain('الموضوع');
    expect(body).not.toContain('مصطلحات');
    expect(body).not.toContain('المصادر');
  });
});
