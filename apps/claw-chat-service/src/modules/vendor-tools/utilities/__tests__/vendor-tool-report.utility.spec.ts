import {
  buildVendorToolMetaPart,
  sanitiseVendorSources,
  vendorToolReportOf,
  vendorToolsRan,
} from '../vendor-tool-report.utility';

describe('sanitiseVendorSources', () => {
  it('keeps web links only, drops duplicates and control characters, and stops at the cap', () => {
    const kept = sanitiseVendorSources(
      [
        { url: 'https://a.example/x', title: 'A\u0000\nTitle' },
        { url: 'https://a.example/x', title: 'again' },
        { url: 'javascript:alert(1)', title: 'bad' },
        { url: 'file:///etc/passwd', title: 'bad' },
        { url: 'http://b.example', title: 5 },
        { url: 'https://c.example', title: 'C' },
      ],
      2,
    );
    expect(kept).toEqual([
      { url: 'https://a.example/x', title: 'A  Title' },
      { url: 'http://b.example', title: '' },
    ]);
  });

  it('cuts a long title and refuses a long link', () => {
    const [source] = sanitiseVendorSources(
      [
        { url: `https://a.example/${'x'.repeat(3000)}`, title: 't' },
        { url: 'https://ok.example', title: 'y'.repeat(500) },
      ],
      5,
    );
    expect(source?.url).toBe('https://ok.example');
    expect(source?.title).toHaveLength(200);
  });

  it('keeps nothing when the cap is not a positive whole number', () => {
    expect(sanitiseVendorSources([{ url: 'https://a.example', title: '' }], 0)).toEqual([]);
  });
});

describe('vendorToolReportOf', () => {
  it('reads Claude units', () => {
    const report = vendorToolReportOf(
      {
        vendorToolUnits: { webSearchRequests: 2, webFetchRequests: 1, codeExecutionRequests: 0 },
        vendorToolSources: [{ url: 'https://a.example', title: 'A' }],
      },
      8,
    );
    expect(report).toMatchObject({ searchCalls: 2, fetchCalls: 1, codeRuns: 0 });
    expect(report.sources).toHaveLength(1);
  });

  it('reads OpenAI and xAI usage', () => {
    const report = vendorToolReportOf(
      {
        vendorToolUsage: {
          web_search_calls: 3,
          code_execution_calls: 1,
          sources: [{ url: 'https://a.example', title: '' }],
        },
      },
      8,
    );
    expect(report).toMatchObject({ searchCalls: 3, codeRuns: 1 });
  });

  it('counts a Gemini answer that cites search pages as one search when no query is listed', () => {
    const report = vendorToolReportOf(
      {
        vendorToolEvidence: {
          searchQueries: 0,
          urlRetrievals: 0,
          codeRuns: 0,
          sources: [{ url: 'https://a.example', title: '' }],
        },
      },
      8,
    );
    expect(report.searchCalls).toBe(1);
  });

  it('counts the listed Gemini queries when there are more than one', () => {
    expect(
      vendorToolReportOf(
        { vendorToolEvidence: { searchQueries: 3, urlRetrievals: 0, codeRuns: 0, sources: [] } },
        8,
      ).searchCalls,
    ).toBe(3);
  });

  it('is empty when nothing ran, and junk counts as zero', () => {
    const report = vendorToolReportOf({}, 8);
    expect(vendorToolsRan(report)).toBe(false);
    expect(
      vendorToolReportOf(
        {
          vendorToolUsage: {
            web_search_calls: Number.NaN,
            code_execution_calls: -4,
            sources: [],
          },
        },
        8,
      ),
    ).toMatchObject({ searchCalls: 0, codeRuns: 0 });
  });
});

describe('buildVendorToolMetaPart', () => {
  it('is empty when no tool ran', () => {
    expect(buildVendorToolMetaPart({}, 8)).toEqual({});
  });

  it('stores the counts and the sources under one key', () => {
    expect(
      buildVendorToolMetaPart(
        {
          vendorToolUnits: { webSearchRequests: 1, webFetchRequests: 0, codeExecutionRequests: 0 },
          vendorToolSources: [{ url: 'https://a.example', title: 'A' }],
        },
        8,
      ),
    ).toEqual({
      vendorTools: {
        searches: 1,
        fetches: 0,
        codeRuns: 0,
        sources: [{ url: 'https://a.example', title: 'A' }],
      },
    });
  });
});
