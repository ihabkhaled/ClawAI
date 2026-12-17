import { CommonCrawlAdapter } from '../adapters/common-crawl.adapter';
import { GdeltAdapter } from '../adapters/gdelt.adapter';
import { MarginaliaAdapter } from '../adapters/marginalia.adapter';
import { WaybackAdapter } from '../adapters/wayback.adapter';
import {
  COMMON_CRAWL_REPLY,
  GDELT_REPLY_DOCUMENTED,
  MARGINALIA_REPLY_DOCUMENTED,
  WAYBACK_REPLY_DOCUMENTED,
} from './free-source-replies.fixtures';
import { vetFreeHits } from '../utilities/free-source-hit.utility';

vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: vi.fn() } }));

describe('free source reply parsing', () => {
  it('reads a GDELT article list, maps the language name to a code and the date to ISO', () => {
    const hits = new GdeltAdapter().parse(GDELT_REPLY_DOCUMENTED);
    expect(hits[0]).toMatchObject({
      url: 'https://www.lemonde.fr/planete/article/2026/11/20/sommet-climat.html',
      language: 'fr',
      publishedAt: '2026-11-20T09:30:00.000Z',
    });
    // The hostile link is parsed here and refused by the vetting.
    expect(vetFreeHits(hits, 10)).toHaveLength(1);
  });

  it('treats an empty GDELT body as no hits and a non-JSON body as a failure', () => {
    const adapter = new GdeltAdapter();
    expect(adapter.parse('  ')).toEqual([]);
    expect(adapter.parse('{}')).toEqual([]);
    expect(() => adapter.parse('Please limit requests to one every 5 seconds')).toThrow(
      /not JSON/u,
    );
    expect(() => adapter.parse('{"articles":"nope"}')).toThrow(/expected shape/u);
  });

  it('reads Marginalia results and the vetting drops markup and internal hosts', () => {
    const hits = new MarginaliaAdapter().parse(MARGINALIA_REPLY_DOCUMENTED);
    const vetted = vetFreeHits(hits, 10);
    expect(vetted).toHaveLength(1);
    expect(vetted[0]).toMatchObject({
      title: 'Sourdough notes',
      snippet: 'My starter & flour log.',
    });
  });

  it('reads the real Common Crawl index reply (one JSON object per line)', () => {
    const hits = new CommonCrawlAdapter().parse(COMMON_CRAWL_REPLY);
    expect(hits.map((hit) => hit.url)).toEqual(['https://www.example.com/', 'http://example.com/']);
    expect(
      new CommonCrawlAdapter().parse('not json\n{"url":"https://a.example.org/x"}\n'),
    ).toHaveLength(1);
  });

  it('reads a Wayback CDX array, skipping the header row, and keeps the original address', () => {
    const hits = new WaybackAdapter().parse(WAYBACK_REPLY_DOCUMENTED);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({
      url: 'https://www.example.org/news/solar-power-2019',
      title: 'solar power 2019',
    });
    expect(hits[0]?.snippet).toContain('20190315');
    expect(vetFreeHits(hits, 10)).toHaveLength(1);
    expect(new WaybackAdapter().parse('')).toEqual([]);
    expect(() => new WaybackAdapter().parse('{"a":1}')).toThrow(/expected shape/u);
  });
});
