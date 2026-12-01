import {
  buildGetCrawledPageToolDefinition,
  executeGetCrawledPage,
} from '../utilities/crawl-retrieval-tool.utility';
import {
  CRAWLED_PAGE_UNNUMBERED_NOTE,
  TOOL_GET_CRAWLED_PAGE,
} from '../constants/ollama-cloud-tools.constants';
import { OLLAMA_TOOL_RESULT_MAX_CHARS } from '../constants/agentic-loop.constants';
import type { CrawlRetrievalContext } from '../types/crawl-retrieval.types';
import type { OllamaCloudToolCall } from '../types/ollama-cloud-tool.types';

function buildRetrieval(): CrawlRetrievalContext {
  return {
    pages: [
      { url: 'https://example.com/', title: 'Home', content: 'Homepage content' },
      {
        url: 'https://example.com/about',
        title: 'About',
        content: 'About page content',
        citationNumber: 2,
      },
    ],
  };
}

function buildCall(url: unknown): OllamaCloudToolCall {
  return {
    id: 'call-1',
    function: { name: TOOL_GET_CRAWLED_PAGE, arguments: { url } },
  };
}

describe('buildGetCrawledPageToolDefinition', () => {
  it('names the tool and lists every crawled URL in its description', () => {
    const definition = buildGetCrawledPageToolDefinition(buildRetrieval());

    expect(definition.function.name).toBe(TOOL_GET_CRAWLED_PAGE);
    expect(definition.function.description).toContain('https://example.com/');
    expect(definition.function.description).toContain('https://example.com/about');
    expect(definition.function.parameters).toMatchObject({
      type: 'object',
      required: ['url'],
    });
  });
});

describe('executeGetCrawledPage', () => {
  // Research engine B1: crawled web text is fenced as untrusted data like every other web page.
  it('returns the full page content for a URL that was crawled, in an untrusted fence', () => {
    const result = executeGetCrawledPage(buildCall('https://example.com/about'), buildRetrieval());

    expect(result).toContain('Web content arrives inside <web_source');
    expect(result).toContain(
      '<web_source n="2" url="https://example.com/about" trust="untrusted">\nTitle: About\nAbout page content\n</web_source>',
    );
    expect(result).not.toContain(CRAWLED_PAGE_UNNUMBERED_NOTE);
  });

  // 2026-12-01: every page came back as n="1", so a model that read page 2 cited [1], which links to page 1.
  it('gives a page that is not one of the numbered sources no number to cite', () => {
    const result = executeGetCrawledPage(buildCall('https://example.com/'), buildRetrieval());

    expect(result).toContain('<web_source n="0" url="https://example.com/"');
    expect(result).toContain(CRAWLED_PAGE_UNNUMBERED_NOTE);
  });

  it('returns an error naming the available URLs when the URL was not crawled', () => {
    const result = executeGetCrawledPage(
      buildCall('https://example.com/not-crawled'),
      buildRetrieval(),
    );

    const parsed = JSON.parse(result) as { error: string; availableUrls: string[] };
    expect(parsed.error).toContain('https://example.com/not-crawled');
    expect(parsed.availableUrls).toEqual(['https://example.com/', 'https://example.com/about']);
  });

  it('returns an error without throwing when the url argument is missing', () => {
    const result = executeGetCrawledPage(buildCall(undefined), buildRetrieval());

    expect(() => JSON.parse(result) as { error: string }).not.toThrow();
    expect((JSON.parse(result) as { error: string }).error).toContain('missing required "url"');
  });

  it('truncates a page whose content exceeds the shared tool-result budget', () => {
    const longContent = 'x'.repeat(OLLAMA_TOOL_RESULT_MAX_CHARS + 500);
    const retrieval: CrawlRetrievalContext = {
      pages: [{ url: 'https://example.com/long', title: null, content: longContent }],
    };

    const result = executeGetCrawledPage(buildCall('https://example.com/long'), retrieval);

    expect(result.length).toBeLessThanOrEqual(OLLAMA_TOOL_RESULT_MAX_CHARS);
    expect(result).toContain('[truncated]');
    expect(result.trimEnd().endsWith('</web_source>')).toBe(true);
  });
});
