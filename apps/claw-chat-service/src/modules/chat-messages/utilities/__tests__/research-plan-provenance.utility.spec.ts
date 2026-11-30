import { PlannedResearchAction } from '../../../../common/enums/planned-research-action.enum';
import { parseResearchPlan } from '../research-plan.utility';

// Owner report 2026-11-30: the planner planned a crawl of an address nobody provided. Measured on the local stack
// before the fix: "read the Prisma docs site" planned a crawl of https://www.prisma.io/docs, an address the user never
// wrote, and "open that link" crawled a page only an earlier AI answer had made up.
describe('parseResearchPlan address provenance', () => {
  const raw = (urls: string[], action = 'crawl'): string =>
    JSON.stringify({
      action,
      urls,
      query: 'prisma migrate production',
      render: 'js',
      thinking: 'I will read the docs site.',
      narration: 'I will read the Prisma docs.',
    });

  it('drops an invented address and searches instead, without the narration about reading it', () => {
    const plan = parseResearchPlan(raw(['https://www.prisma.io/docs']), []);

    expect(plan).toMatchObject({
      action: PlannedResearchAction.SEARCH,
      urls: [],
      query: 'prisma migrate production',
      narration: '',
      thinking: '',
      depth: 1,
    });
    expect(plan?.render).toBeUndefined();
  });

  it('keeps the user link and drops an invented one beside it', () => {
    const plan = parseResearchPlan(
      raw(['https://a.example.com/page', 'https://invented.example.net/x'], 'crawl_then_search'),
      ['https://a.example.com/page'],
    );

    expect(plan?.urls).toEqual(['https://a.example.com/page']);
    expect(plan?.action).toBe(PlannedResearchAction.CRAWL_THEN_SEARCH);
  });

  it('never crawls an invented path on a host the user did write', () => {
    const plan = parseResearchPlan(raw(['https://acme.com/pricing/guessed']), [], {
      provenance: { typedTexts: ['what is acme.com about'], readUrls: [] },
    });

    expect(plan?.urls).toEqual([]);
    expect(plan?.action).toBe(PlannedResearchAction.SEARCH);
  });

  it('keeps an address the user wrote earlier, in any spelling of the same address', () => {
    const plan = parseResearchPlan(raw(['https://www.acme.com/pricing/']), [], {
      provenance: { typedTexts: ['read http://acme.com/pricing please'], readUrls: [] },
    });

    expect(plan?.urls).toEqual(['https://www.acme.com/pricing/']);
    expect(plan?.action).toBe(PlannedResearchAction.CRAWL);
  });

  it('keeps an address a search or a read page returned', () => {
    const plan = parseResearchPlan(raw(['https://docs.found.dev/guide?v=2#intro']), [], {
      provenance: { typedTexts: [], readUrls: ['https://docs.found.dev/guide?v=2'] },
    });

    expect(plan?.urls).toEqual(['https://docs.found.dev/guide?v=2#intro']);
  });

  it('treats a different query string as a different address', () => {
    const plan = parseResearchPlan(raw(['https://found.dev/guide?leak=secret']), [], {
      provenance: { typedTexts: [], readUrls: ['https://found.dev/guide'] },
    });

    expect(plan?.urls).toEqual([]);
  });

  it('keeps any page of the platform own configured site', () => {
    const plan = parseResearchPlan(raw(['https://claw.example/pricing']), [], {
      provenance: { typedTexts: [], readUrls: [], siteUrl: 'https://claw.example' },
    });

    expect(plan?.urls).toEqual(['https://claw.example/pricing']);
  });

  it('keeps the front page of a domain the user typed that the link detector does not know', () => {
    const provenance = { typedTexts: ['افتح موقع acme.museum وقولي المواعيد'], readUrls: [] };

    expect(parseResearchPlan(raw(['https://www.acme.museum/']), [], { provenance })?.urls).toEqual([
      'https://www.acme.museum/',
    ]);
    // A longer or shorter host that merely contains it is not the one typed.
    expect(parseResearchPlan(raw(['https://cme.museum/']), [], { provenance })?.urls).toEqual([]);
    expect(
      parseResearchPlan(raw(['https://acme.museum.evil.net/']), [], { provenance })?.urls,
    ).toEqual([]);
  });

  it('does not read a domain out of an email address', () => {
    const plan = parseResearchPlan(raw(['https://acme.museum/']), [], {
      provenance: { typedTexts: ['mail bob@acme.museum about it'], readUrls: [] },
    });

    expect(plan?.urls).toEqual([]);
  });

  it('does not list the same page twice when the model respells the user link', () => {
    const plan = parseResearchPlan(raw(['https://www.example.com']), ['https://example.com/']);

    expect(plan?.urls).toEqual(['https://example.com/']);
  });
});
