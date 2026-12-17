// A tiny web for the probe tests: each site is a real HTTP server on 127.0.0.1 with a route table, and it records every
// request it gets so a test can prove what the probe did NOT ask for.
import http from 'node:http';

export const SENTENCE =
  'The council met on Tuesday to discuss the new transport plan for the harbour district and its costs. ';
export const longText = (chars = 600) =>
  SENTENCE.repeat(Math.ceil(chars / SENTENCE.length)).slice(0, chars);

export const html = (title, body, head = '') =>
  `<!doctype html><html lang="en"><head><title>${title}</title>${head}</head><body>${body}</body></html>`;
export const articlePage = (title, chars = 600, head = '') =>
  html(title, `<main><article><h1>${title}</h1><p>${longText(chars)}</p></article></main>`, head);

/** routes: { '/path?query' | '/path': spec | (req, res) => void }. spec: { status, type, body, headers, gzip }. */
export async function startSite(routes = {}) {
  // A map, so a request path can only reach a route the test wrote, never a property every object has.
  const routeOf = new Map(Object.entries(routes));
  const hits = [];
  const live = { inFlight: 0, maxInFlight: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    hits.push({
      path: url.pathname + url.search,
      ua: req.headers['user-agent'],
      auth: req.headers.authorization,
      at: Date.now(),
    });
    live.inFlight += 1;
    live.maxInFlight = Math.max(live.maxInFlight, live.inFlight);
    res.on('close', () => {
      live.inFlight -= 1;
    });
    const route = routeOf.get(url.pathname + url.search) ?? routeOf.get(url.pathname);
    if (typeof route === 'function') {
      route(req, res, hits);
      return;
    }
    const spec = route ?? { status: 404, type: 'text/plain', body: 'not found' };
    res.writeHead(spec.status ?? 200, {
      'Content-Type': spec.type ?? 'text/html; charset=utf-8',
      ...spec.headers,
    });
    res.end(spec.body ?? '');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    host: `127.0.0.1:${port}`,
    origin: `http://127.0.0.1:${port}`,
    hits,
    live,
    site: (extra = {}) => ({
      domain: `127.0.0.1:${port}`,
      baseUrl: `http://127.0.0.1:${port}`,
      name: 'fixture',
      ...extra,
    }),
    pathsHit: () => hits.map((hit) => hit.path),
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

export const fastOptions = (overrides = {}) => ({
  concurrency: 4,
  hostDelayMs: 0,
  maxCrawlDelayMs: 1000,
  timeoutMs: 2000,
  maxBytes: 512 * 1024,
  maxRedirects: 5,
  minTextChars: 200,
  postMinTextChars: 60,
  crawlPages: 3,
  allowLocalForTests: true,
  ...overrides,
});
