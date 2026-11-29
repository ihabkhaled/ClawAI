import { AppConfig } from '../../../app/config/app.config';
import { articleBriefSchema } from '../../generation/types/article-brief.types';
import {
  buildBriefResearchQueries,
  localQueriesOf,
  localQueryLocales,
} from '../../generation/utilities/research-query.utility';
import { ResearchClient } from '../research.client';

// Owner 2026-11-29: Threads must search in several languages and countries, with more sources.
const brief = {
  subject: 'A road bridge collapse in Egypt',
  researchQueries: ['bridge collapse Egypt 2026', 'Egypt bridge inspection failure'],
  localQueries: [
    { query: 'انهيار كوبري في مصر', language: 'ar', country: 'eg' },
    { query: 'effondrement pont Égypte', language: 'fr', country: 'fr' },
  ],
};

describe('queries in the story’s languages', () => {
  it('keeps well-formed ones and drops a bad language or country code', () => {
    const parsed = articleBriefSchema.parse({
      subject: brief.subject,
      researchQueries: [],
      localQueries: [
        { query: ' انهيار كوبري ', lang: 'AR', country: 'EG' },
        { query: 'x', lang: 'arabic' },
        { query: 'Brücke Einsturz', lang: 'de', country: 'Germany' },
        { query: '', lang: 'fr' },
      ],
    });

    expect(localQueriesOf(parsed.localQueries)).toEqual([
      { query: 'انهيار كوبري', language: 'ar', country: 'eg' },
      { query: 'Brücke Einsturz', language: 'de' },
    ]);
  });

  it('still reads a planner reply without them', () => {
    expect(articleBriefSchema.parse({ subject: 'Topic here' }).localQueries).toEqual([]);
  });

  it('runs them between the English ones, so a spend stop keeps both, and allows more of them', () => {
    const queries = buildBriefResearchQueries('Bridge collapse', brief);

    expect(queries.indexOf('انهيار كوبري في مصر')).toBeLessThanOrEqual(2);
    expect(queries).toContain('effondrement pont Égypte');
    const many = {
      ...brief,
      researchQueries: Array.from({ length: 6 }, (_, index) => `english query ${String(index)}`),
      localQueries: Array.from({ length: 6 }, (_, index) => ({
        query: `requête ${String(index)}`,
        language: 'fr',
      })),
    };
    expect(buildBriefResearchQueries('Bridge collapse', many)).toHaveLength(12);
  });

  it('knows which language and country each local query is for', () => {
    expect(localQueryLocales(brief).get('انهيار كوبري في مصر')).toEqual({
      language: 'ar',
      country: 'eg',
    });
    expect(localQueryLocales(brief).get('bridge collapse egypt 2026')).toBeUndefined();
  });
});

describe('the research request', () => {
  beforeEach(() => {
    vi.stubEnv('THREAD_GENERATION_DATABASE_URL', 'postgresql://claw:secret@localhost:5432/db');
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 't'.repeat(40));
    vi.stubEnv('RESEARCH_SERVICE_URL', 'http://research-service:4016');
    AppConfig.validate();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('asks the search engines in that language and country, and only then', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: 'r', status: 'COMPLETED', bundle: {} }), {
          status: 200,
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await new ResearchClient().run('owner-1', 'انهيار كوبري', 'c1', {
      language: 'ar',
      country: 'eg',
    });
    await new ResearchClient().run('owner-1', 'bridge collapse', 'c1');

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1].body)).filters).toEqual({
      language: 'ar',
      country: 'eg',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1].body))).not.toHaveProperty('filters');
  });
});
