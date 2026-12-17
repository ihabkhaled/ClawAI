// The site verdict, as written in the plan (section 8.1). "Works" means real text for at least 2 of the 3 URLs
// (home or listing, one article or post, one search or tag page) by a lawful route. A block by the site is a result.
export const VERDICTS = [
  'READ_LIVE',
  'READ_FEED',
  'READ_API',
  'METADATA_ONLY',
  'ARCHIVED',
  'SNIPPET_ONLY',
  'BLOCKED',
  'DEAD',
];
const CLASS_VERDICT = { LIVE: 'READ_LIVE', API: 'READ_API', FEED: 'READ_FEED' };
const CLASS_ORDER = ['LIVE', 'API', 'FEED'];
const REQUIRED_SLOTS = 2;

export function computeVerdict(rows, home) {
  const probes = rows.filter((row) => row.kind === 'probe');
  const slotsByClass = { LIVE: new Set(), API: new Set(), FEED: new Set() };
  for (const row of probes) {
    for (const slot of row.reads ?? []) {
      slotsByClass[row.class]?.add(slot);
    }
  }
  const union = new Set(CLASS_ORDER.flatMap((cls) => [...slotsByClass[cls]]));
  const crawlRead = probes.filter((row) => row.method === 'M4' && row.crawlRead === true).length;
  const routes = [
    ...new Set(
      probes
        .filter((row) => (row.reads ?? []).length > 0 || row.crawlRead === true)
        .map((row) => `${row.method}:${row.route}`),
    ),
  ].sort();
  const readSlots = {
    home: union.has('home'),
    article: union.has('article'),
    search: union.has('search'),
  };
  const common = {
    routes,
    readSlots,
    crawl: { read: crawlRead, total: probes.filter((row) => row.method === 'M4').length },
  };

  const direct = CLASS_ORDER.find((cls) => slotsByClass[cls].size >= REQUIRED_SLOTS);
  if (direct !== undefined) {
    return { ...common, verdict: CLASS_VERDICT[direct], reason: null };
  }
  if (crawlRead >= REQUIRED_SLOTS) {
    return { ...common, verdict: 'READ_LIVE', reason: 'crawl_of_three_pages' };
  }
  if (union.size >= REQUIRED_SLOTS) {
    const best = CLASS_ORDER.find((cls) => slotsByClass[cls].size > 0);
    return { ...common, verdict: CLASS_VERDICT[best], reason: 'mixed_routes' };
  }
  if (probes.some((row) => row.outcome === 'ARCHIVED')) {
    return { ...common, verdict: 'ARCHIVED', reason: 'archived_copy_only' };
  }
  if (union.size === 1 || probes.some((row) => row.evidence === true)) {
    return {
      ...common,
      verdict: 'METADATA_ONLY',
      reason: union.size === 1 ? 'one_url_readable' : 'preview_or_listing_only',
    };
  }
  if (probes.some((row) => row.method === 'M5' && row.snippet === true)) {
    return { ...common, verdict: 'SNIPPET_ONLY', reason: 'found_by_search_only' };
  }
  const homeOutcome = home?.outcome ?? 'ERROR';
  const homeReason = home?.reason ?? null;
  if (homeOutcome === 'BLOCKED' || homeOutcome === 'ROBOTS') {
    return { ...common, verdict: 'BLOCKED', reason: homeReason };
  }
  const blocked = probes.find((row) => row.outcome === 'BLOCKED' || row.outcome === 'ROBOTS');
  if (blocked !== undefined && !probes.some((row) => row.outcome === 'READ')) {
    return { ...common, verdict: 'BLOCKED', reason: blocked.reason };
  }
  if (homeOutcome === 'DEAD' || homeOutcome === 'NOT_FOUND' || homeOutcome === 'ERROR') {
    return { ...common, verdict: 'DEAD', reason: homeReason };
  }
  return { ...common, verdict: 'DEAD', reason: 'nothing_readable' };
}
