#!/usr/bin/env node
// Live proof (2026-11-29): the keyless "Ollama Web" search provider borrows the Ollama connector's
// key, so its results come from ollama.com and not from the Bing / DuckDuckGo scraping fallbacks.
// Local dev stack only; uses the admin from .env. Costs one search.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-ollama-search-key.mjs
const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const results = [];
const check = (name, ok, detail) => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
};
const call = async (token, method, path, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
};

const login = await call(null, 'POST', '/auth/login', {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const token = login.data?.tokens?.accessToken;
if (!token) throw new Error(`login failed ${login.status}`);

const providers = await call(token, 'GET', '/research/search-providers');
const list = providers.data?.data ?? providers.data ?? [];
const ollama = list.find((provider) => provider.kind === 'OLLAMA_WEB');
check('the Ollama web provider has no key of its own', ollama && !ollama.hasSecret, ollama?.name);

const search = await call(token, 'POST', '/research/search', {
  query: 'latest Node.js LTS release',
  providerId: ollama?.id,
  maxResults: 5,
});
const hits = search.data?.results ?? [];
const fallbacks = hits.filter((hit) => String(hit.raw?.source ?? '').endsWith('_fallback'));
check('search answered', search.status === 200 || search.status === 201, `HTTP ${search.status}`);
check('results came back', hits.length > 0, `${hits.length} results`);
check(
  'from ollama.com, not a scraping fallback',
  hits.length > 0 && fallbacks.length === 0,
  hits.map((hit) => hit.raw?.source ?? 'ollama').join(','),
);
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
