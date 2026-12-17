// One site's probe state: the cached pages, the rows written so far and which of the three URLs have been read.
import { classifyAnswer } from './classify.mjs';

export const SLOTS = ['home', 'article', 'search'];

export class SiteContext {
  constructor({ site, client, options }) {
    this.site = site;
    this.client = client;
    this.options = options;
    this.base = (site.baseUrl ?? `https://${site.domain}`).replace(/\/+$/u, '');
    this.rows = [];
    this.pages = new Map();
    this.requests = 0;
    this.started = Date.now();
    this.stop = null;
    this.found = { feedItems: [], sitemapUrls: [], newsTitles: 0, hints: new Set() };
  }

  url(path) {
    return `${this.base}${path}`;
  }

  /** Fetches once per URL per site; later callers get the same answer and their row says `cached`. */
  async page(url, request = {}) {
    const cached = this.pages.get(url);
    if (cached !== undefined) {
      return { ...cached, cached: true };
    }
    const result = await this.client.get(url, request);
    const page = {
      url,
      result,
      classified: classifyAnswer(result, this.options.minTextChars),
      cached: false,
    };
    this.pages.set(url, page);
    return page;
  }

  /** A JSON answer: `{ page, data }`, `data` null when the body is not JSON. */
  async json(url) {
    const page = await this.page(url, { accept: 'application/json,*/*;q=0.5' });
    let data = null;
    if (page.result.error == null && page.result.status >= 200 && page.result.status < 300) {
      try {
        data = JSON.parse(page.result.body);
      } catch {
        data = null;
      }
    }
    return { page, data };
  }

  /**
   * Adds one row. `reads` lists the slots (home, article, search) this answer proves readable, `cls` is LIVE, API or FEED.
   * `evidence` marks an answer that gave only metadata (title, preview, URL list).
   */
  addRow({
    method,
    route,
    kind,
    slot = null,
    url,
    page = null,
    reads = [],
    cls = null,
    evidence = false,
    found = null,
    textChars = null,
    extra = {},
  }) {
    const result = page?.result;
    const classified = page?.classified;
    this.rows.push({
      kind: 'probe',
      site: this.site.domain,
      method,
      route,
      what: kind,
      slot,
      url,
      finalUrl: result !== undefined && result.finalUrl !== url ? result.finalUrl : undefined,
      httpStatus: result?.status ?? null,
      outcome: extra.outcome ?? classified?.outcome ?? 'OK',
      reason: extra.outcome === undefined ? (classified?.reason ?? null) : (extra.reason ?? null),
      textChars: textChars ?? classified?.textChars ?? 0,
      contentType: result?.contentType || undefined,
      bytes: result?.bytes,
      truncated: result?.truncated ? true : undefined,
      ms: result?.ms,
      robots: result?.robots?.verdict,
      robotsRule: result?.robots?.rule ?? undefined,
      cached: page?.cached ? true : undefined,
      found: found ?? undefined,
      reads,
      class: reads.length > 0 ? cls : null,
      evidence: reads.length === 0 && evidence ? true : undefined,
      ...extra.fields,
    });
  }

  skipped(method, route, what, reason, slot = null) {
    this.rows.push({
      kind: 'probe',
      site: this.site.domain,
      method,
      route,
      what,
      slot,
      url: null,
      outcome: 'SKIPPED',
      reason,
      textChars: 0,
      reads: [],
      class: null,
    });
  }

  /** The site's host stopped answering or blocked us: nothing more is requested. */
  haltOn(page) {
    const outcome = page.classified.outcome;
    if (outcome === 'BLOCKED' || outcome === 'DEAD') {
      this.stop = { outcome, reason: page.classified.reason };
    }
  }
}
