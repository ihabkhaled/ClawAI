// What a stored turn says about its research, and the deterministic expectation checks.

const RESEARCH_NARRATION = new Set([
  'search_started',
  'search_done',
  'crawl_started',
  'crawl_progress',
  'crawl_done',
  'page_read',
  'back_to_ai',
  'replanned',
]);

const asArray = (v) => (Array.isArray(v) ? v : []);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function narrationCounters(narration) {
  const out = {
    maxRound: 0,
    queries: new Set(),
    languages: new Set(),
    duplicatesRemoved: 0,
    reusedFromThread: 0,
    pages: 0,
    providers: new Set(),
  };
  for (const n of narration) {
    const p = isObj(n.params) ? n.params : n;
    if (Number.isFinite(Number(p.round))) out.maxRound = Math.max(out.maxRound, Number(p.round));
    for (const q of asArray(p.queries))
      out.queries.add(typeof q === 'string' ? q : JSON.stringify(q));
    if (typeof p.query === 'string') out.queries.add(p.query);
    for (const l of asArray(p.languages)) out.languages.add(String(l));
    if (Number.isFinite(Number(p.duplicatesRemoved)))
      out.duplicatesRemoved += Number(p.duplicatesRemoved);
    if (p.reusedFromThread === true) out.reusedFromThread += 1;
    else if (Number.isFinite(Number(p.reusedFromThread)))
      out.reusedFromThread += Number(p.reusedFromThread);
    if (typeof p.providers === 'string')
      for (const name of p.providers.split(',')) out.providers.add(name.trim());
    if (n.kind === 'crawl_done' && Number.isFinite(Number(p.pages ?? p.count)))
      out.pages = Math.max(out.pages, Number(p.pages ?? p.count));
  }
  return out;
}

/**
 * Pull research facts out of the stored messages. The API shape is still moving,
 * so every field is optional: user.metadata.research (run record + bundle),
 * assistant.metadata.research (same), and assistant.metadata.narration.
 */
export function extractResearch(userMsg, assistantMsg) {
  const um = isObj(userMsg?.metadata) ? userMsg.metadata : {};
  const am = isObj(assistantMsg?.metadata) ? assistantMsg.metadata : {};
  const record = isObj(um.research) ? um.research : isObj(am.research) ? am.research : null;
  const narration = asArray(am.narration).concat(asArray(um.narration)).filter(isObj);
  const narrated = narration.some((n) => RESEARCH_NARRATION.has(n.kind));
  const ran = record !== null || narrated;
  const bundle = isObj(record?.bundle) ? record.bundle : null;
  const c = narrationCounters(narration);
  const sources = Math.max(
    asArray(bundle?.items).length,
    asArray(bundle?.sources).length,
    asArray(record?.sources).length,
    c.pages,
  );
  // depth = research rounds actually run; a run with no round info counts as 1.
  const depth = !ran
    ? 0
    : c.maxRound > 0
      ? c.maxRound
      : Math.max(1, Number(record?.depth ?? bundle?.depth ?? 1) || 1);
  const stats = isObj(bundle?.stats) ? bundle.stats : null;
  const warnings = asArray(bundle?.warnings).map(String);
  return {
    ran,
    depth,
    sources,
    queries: Math.max(c.queries.size, asArray(stats?.queries).length),
    languages: [...c.languages],
    duplicatesRemoved: c.duplicatesRemoved,
    reusedFromThread: c.reusedFromThread,
    narrationSteps: narration.length,
    mode: typeof record?.mode === 'string' ? record.mode : null,
    pagesRead: Number.isFinite(Number(stats?.pagesRead)) ? Number(stats.pagesRead) : null,
    providers: [...new Set([...c.providers, ...asArray(stats?.providersUsed).map(String)])].filter(
      (name) => name.length > 0,
    ),
    // Counts only: a warning text may carry a URL, never needed for the score.
    providerFailures: warnings
      .map((w) => /^Provider (.+?) (failed|skipped)/.exec(w))
      .filter((m) => m !== null)
      .map((m) => `${m[1]} ${m[2]}`),
    warningCount: warnings.length,
    fetchWallMs: Number(bundle?.fetchSummary?.wallMs) || null,
  };
}

export function countCitations(text) {
  const nums = new Set();
  const re = /\[(\d{1,3}(?:\s*[,;\-–]\s*\d{1,3})*)\]/g;
  for (const m of String(text ?? '').matchAll(re)) {
    for (const n of m[1].split(/[,;\-–]/)) nums.add(n.trim());
  }
  return nums.size;
}

export function score(c, r) {
  const e = c.expect;
  const checks = {};
  checks.decision = e.research === 'either' ? true : e.research === 'yes' ? r.ran : !r.ran;
  const depthOk =
    (e.minDepth === undefined || r.depth >= e.minDepth) &&
    (e.maxDepth === undefined || r.depth <= e.maxDepth);
  // a wrong decision is already reported under `decision`; do not double-count it as a depth miss
  checks.depth = checks.decision ? depthOk : true;
  const answer = String(r.answer ?? '').toLowerCase();
  checks.mentions = (e.mustMention ?? []).every((t) => answer.includes(String(t).toLowerCase()));
  checks.citation = r.ran ? r.citations >= 1 : true;
  const pass = Object.values(checks).every(Boolean);
  const kind =
    e.research === 'no' && r.ran
      ? 'false_positive'
      : e.research === 'yes' && !r.ran
        ? 'false_negative'
        : null;
  return { checks, pass, kind };
}
