import { describe, expect, it } from 'vitest';
import { buildGeminiServerTools, extractGeminiToolEvidence } from '../gemini-server-tools.utility';

describe('buildGeminiServerTools', () => {
  it('sends no tools field when the switch is absent or all off', () => {
    expect(buildGeminiServerTools(undefined)).toBeUndefined();
    expect(
      buildGeminiServerTools({ googleSearch: false, urlContext: false, codeExecution: false }),
    ).toBeUndefined();
  });

  it('sends only the tools that are on', () => {
    expect(
      buildGeminiServerTools({ googleSearch: true, urlContext: false, codeExecution: true }),
    ).toEqual([{ google_search: {} }, { code_execution: {} }]);
    expect(
      buildGeminiServerTools({ googleSearch: false, urlContext: true, codeExecution: false }),
    ).toEqual([{ url_context: {} }]);
  });
});

describe('extractGeminiToolEvidence', () => {
  it('counts units and keeps unique http sources up to the cap', () => {
    const evidence = extractGeminiToolEvidence(
      {
        candidates: [
          {
            groundingMetadata: {
              webSearchQueries: ['a', 'b'],
              groundingChunks: [
                { web: { uri: 'https://a.example/x', title: 'A' } },
                { web: { uri: 'https://a.example/x', title: 'A again' } },
                { web: { uri: 'javascript:alert(1)', title: 'bad' } },
                { web: { uri: 'https://b.example/y', title: 'B' } },
              ],
            },
            url_context_metadata: {
              url_metadata: [{ retrieved_url: 'https://c.example/z' }],
            },
            content: {
              parts: [{ text: 'hi' }, { executable_code: { code: 'print(1)' } }],
            },
          },
        ],
      },
      3,
    );
    expect(evidence.searchQueries).toBe(2);
    expect(evidence.urlRetrievals).toBe(1);
    expect(evidence.codeRuns).toBe(1);
    expect(evidence.sources.map((source) => source.url)).toEqual([
      'https://a.example/x',
      'https://b.example/y',
      'https://c.example/z',
    ]);
  });

  it('reports zero for a plain response', () => {
    expect(
      extractGeminiToolEvidence({ candidates: [{ content: { parts: [{ text: 'x' }] } }] }, 5),
    ).toEqual({
      searchQueries: 0,
      urlRetrievals: 0,
      codeRuns: 0,
      sources: [],
    });
  });
});
