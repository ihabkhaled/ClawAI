#!/usr/bin/env node
// Makes the search provider rows that point at the fake vendors, through the real admin API and the real templates
// (slice sp-templates): the row is the template's own, only the base URL is overridden. WAITS FOR sp-generic-adapter
// and sp-templates to be on the stack: until then it reports NOT_RUN and changes nothing.
//   node register-fake-vendor.mjs            create the rows (enabled)
//   node register-fake-vendor.mjs --remove   delete them
// Row names all start with "DR E2E ". The key is a made-up word (fake-key-ok); `--key=fake-key-nocredit` makes a row
// whose vendor answers 402, `--key=fake-key-ratelimit` 429, and so on (see fake-vendor.mjs KEY_MODES).
import { adminToken, call } from './lib/api.mjs';
import { VENDOR_HOSTS } from './lib/fixtures.mjs';

const PREFIX = 'DR E2E ';
const key = (process.argv.find((arg) => arg.startsWith('--key=')) ?? '--key=fake-key-ok').slice(6);
const WANT = [
  {
    templateId: 'serpent-web',
    engineId: 'google',
    name: `${PREFIX}web google`,
    baseUrl: `https://${VENDOR_HOSTS.serpent}`,
  },
  {
    templateId: 'serpent-web',
    engineId: 'bing',
    name: `${PREFIX}web bing`,
    baseUrl: `https://${VENDOR_HOSTS.serpent}`,
  },
  {
    templateId: 'serpent-web',
    engineId: 'ddg',
    name: `${PREFIX}web ddg`,
    baseUrl: `https://${VENDOR_HOSTS.serpent}`,
  },
  { templateId: 'serpent-news', name: `${PREFIX}news`, baseUrl: `https://${VENDOR_HOSTS.serpent}` },
  { templateId: 'serpapi', name: `${PREFIX}serpapi`, baseUrl: `https://${VENDOR_HOSTS.serpapi}` },
];

const token = await adminToken();
const existing = await call('GET', '/research/search-providers', { token });
const mine = (Array.isArray(existing.json) ? existing.json : (existing.json?.data ?? [])).filter(
  (row) => String(row.name).startsWith(PREFIX),
);

if (process.argv.includes('--remove')) {
  for (const row of mine)
    console.log(
      `delete ${row.name}: HTTP ${(await call('DELETE', `/research/search-providers/${row.id}`, { token })).status}`,
    );
  process.exit(0);
}

const templates = await call('GET', '/research/search-provider-templates', { token });
if (templates.status !== 200 || !Array.isArray(templates.json)) {
  console.log(
    `NOT_RUN: the stack has no provider templates yet (HTTP ${templates.status}); sp-templates is not on this stack.`,
  );
  process.exit(0);
}
const ids = new Map(templates.json.map((template) => [template.slug ?? template.id, template.id]));
for (const want of WANT) {
  if (mine.some((row) => row.name === want.name)) {
    console.log(`exists  ${want.name}`);
    continue;
  }
  const templateId = ids.get(want.templateId);
  if (templateId === undefined) {
    console.log(`skipped ${want.name}: no template ${want.templateId}`);
    continue;
  }
  const res = await call('POST', '/research/search-providers/from-template', {
    token,
    body: {
      templateId,
      name: want.name,
      apiKey: key,
      ...(want.engineId ? { engineId: want.engineId } : {}),
      enabled: true,
      overrides: { baseUrl: want.baseUrl },
    },
  });
  console.log(
    `${res.status === 201 ? 'created' : 'FAILED '} ${want.name}: HTTP ${res.status} ${res.status === 201 ? '' : res.text.slice(0, 200)}`,
  );
}
