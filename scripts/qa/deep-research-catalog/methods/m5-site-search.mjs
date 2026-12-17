// M5: can the site be FOUND? A `site:<domain>` query through each configured search engine. Pluggable: the engines come
// from a JSON file (`--search-config`); an engine whose key variable is empty is skipped with its reason. Keys are read
// from the environment by name and are never written anywhere. Only the public domain is sent to a vendor.
import { readFileSync } from 'node:fs';

export function loadEngines(options) {
  if (!options.searchConfig) {
    return { engines: [], skipped: [{ engine: '*', reason: 'no --search-config file was given' }] };
  }
  const list = JSON.parse(readFileSync(options.searchConfig, 'utf8'));
  const engines = [];
  const skipped = [];
  for (const engine of Array.isArray(list) ? list : []) {
    const needsKey = engine.keyEnv !== undefined && engine.keyEnv !== '';
    if (
      typeof engine.name !== 'string' ||
      typeof engine.urlTemplate !== 'string' ||
      !engine.urlTemplate.includes('{query}')
    ) {
      skipped.push({
        engine: String(engine.name ?? '?'),
        reason: 'the entry needs a name and a urlTemplate with {query}',
      });
    } else if (needsKey && !process.env[engine.keyEnv]) {
      skipped.push({
        engine: engine.name,
        reason: `the environment variable named in keyEnv is empty`,
      });
    } else {
      engines.push(engine);
    }
  }
  return { engines, skipped };
}

function pathValue(value, path) {
  return path
    .split('.')
    .reduce((node, key) => (node === null || node === undefined ? undefined : node[key]), value);
}

export async function runM5(ctx, engines) {
  for (const engine of engines) {
    const target = new URL(
      engine.urlTemplate.replace('{query}', encodeURIComponent(`site:${ctx.site.domain}`)),
    );
    const headers = { Accept: 'application/json', 'User-Agent': ctx.client.userAgent };
    const key = engine.keyEnv ? process.env[engine.keyEnv] : undefined;
    if (key && engine.keyIn === 'query') {
      target.searchParams.set(engine.keyName ?? 'api_key', key);
    } else if (key) {
      headers[engine.keyName ?? 'Authorization'] =
        engine.keyScheme === undefined ? `Bearer ${key}` : `${engine.keyScheme} ${key}`;
    }
    const answer = await ctx.client.gate(`engine:${engine.name}`, async () => {
      const started = Date.now();
      try {
        const response = await fetch(target, {
          headers,
          signal: AbortSignal.timeout(ctx.options.timeoutMs * 2),
        });
        return {
          status: response.status,
          json: response.ok ? await response.json() : null,
          ms: Date.now() - started,
        };
      } catch {
        return { status: 0, json: null, ms: Date.now() - started };
      }
    });
    const items =
      answer.json === null ? [] : pathValue(answer.json, engine.itemsPath ?? 'organic_results');
    const fields = { title: 'title', url: 'link', snippet: 'snippet', ...engine.fields };
    const own = (Array.isArray(items) ? items : []).filter((item) => {
      try {
        const host = new URL(String(item?.[fields.url])).host.replace(/^www\./u, '');
        return (
          host === ctx.site.domain.replace(/^www\./u, '') ||
          host.endsWith(`.${ctx.site.domain.replace(/^www\./u, '')}`)
        );
      } catch {
        return false;
      }
    });
    const snippetChars = own.reduce(
      (sum, item) => sum + String(item?.[fields.snippet] ?? '').length,
      0,
    );
    ctx.rows.push({
      kind: 'probe',
      site: ctx.site.domain,
      method: 'M5',
      route: `engine:${engine.name}`,
      what: 'search-discovery',
      slot: null,
      url: null,
      httpStatus: answer.status,
      outcome: answer.json === null ? 'ERROR' : own.length > 0 ? 'READ' : 'THIN',
      reason:
        answer.json === null
          ? `engine_http_${answer.status}`
          : own.length > 0
            ? null
            : 'no_results_for_site',
      textChars: snippetChars,
      ms: answer.ms,
      hits: own.length,
      reads: [],
      class: null,
      snippet: own.length > 0 ? true : undefined,
    });
  }
}
