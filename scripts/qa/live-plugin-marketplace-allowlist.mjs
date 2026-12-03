// Live check of the organization plugin marketplace allowlist (ADR-235) on the LOCAL dev stack only.
// Usage: NODE_EXTRA_CA_CERTS=certs/rootCA.pem node scripts/qa/live-plugin-marketplace-allowlist.mjs .env
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = 'https://claw.local/api/v1';
const env = readFileSync(process.argv[2], 'utf8').split(/\r?\n/u);
const read = (name, fallback) => {
  const line = env.find((l) => l.startsWith(`${name}=`));
  return line === undefined
    ? fallback
    : line
        .slice(name.length + 1)
        .replace(/"/gu, '')
        .trim() || fallback;
};
const stamp = Date.now().toString(36);

async function call(method, path, { token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, json, text };
}

const data = (r) => r.json?.data ?? r.json;
async function login(email, password) {
  const r = await call('POST', '/auth/login', { body: { email, password } });
  const token = data(r)?.accessToken ?? data(r)?.tokens?.accessToken;
  if (!token) throw new Error(`login failed HTTP ${String(r.status)}`);
  return token;
}

const results = [];
const check = (name, ok, detail) => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
};

const admin = await login(read('ADMIN_EMAIL', 'admin@claw.local'), read('ADMIN_PASSWORD', ''));
const org = await call('POST', '/agent/organizations', {
  token: admin,
  body: { name: `QA F081 ${stamp}`, slug: `qa-f081-${stamp}` },
});
const orgId = data(org)?.id;
check('create org', org.status === 201 && Boolean(orgId), `HTTP ${org.status}`);
if (!orgId) process.exit(1);

const put = (token, list) =>
  call('PUT', `/agent/organizations/${orgId}/policy`, {
    token,
    body: { allowedPluginMarketplaces: list },
  });
const effective = async (token) =>
  data(await call('GET', '/agent/organizations/policy/effective', { token }));

const good = await put(admin, [
  'https://m.example/',
  'https://m.example',
  'git+https://github.com/acme/market.git#main',
  '/opt/clawai/market',
]);
const stored =
  data(good)?.allowedPluginMarketplaces ?? data(good)?.policy?.allowedPluginMarketplaces;
check(
  'valid list accepted, normalized and deduplicated',
  good.status === 200 &&
    Array.isArray(stored) &&
    stored.length === 3 &&
    stored[0] === 'https://m.example',
  `HTTP ${good.status} ${JSON.stringify(stored)}`,
);

const own = data(await call('GET', `/agent/organizations/${orgId}/policy`, { token: admin }));
const ownList = own?.allowedPluginMarketplaces ?? own?.policy?.allowedPluginMarketplaces;
check(
  'GET org policy returns the list',
  Array.isArray(ownList) && ownList.length === 3,
  JSON.stringify(ownList),
);

const zeroWidth = String.fromCharCode(0x200b);
const bad = [
  ['http', ['http://m.example']],
  ['credentials in url', [['https://', 'u', ':', 'p', '@m.example'].join('')]],
  ['backslash host trick', ['https://trusted.example' + String.fromCharCode(92) + '@evil.example']],
  ['filesystem root', ['/']],
  ['dot dot host', ['https://../']],
  ['javascript scheme', ['javascript:alert(1)']],
  ['zero width char', [`https://m.exa${zeroWidth}mple`]],
  ['parent segment folder', ['/opt/../etc']],
  ['git ref with dash', ['git+https://github.com/a/b.git#-upload-pack=x']],
  ['21 entries', Array.from({ length: 21 }, (_, i) => `https://m${i}.example`)],
  ['513 chars', [`https://m.example/${'a'.repeat(513)}`]],
  ['not an array', 'https://m.example'],
  ['non-string entry', [42]],
];
for (const [name, list] of bad) {
  const r = await put(admin, list);
  check(`rejected: ${name}`, r.status === 400, `HTTP ${r.status}`);
}

const after = data(await call('GET', `/agent/organizations/${orgId}/policy`, { token: admin }));
const afterList = after?.allowedPluginMarketplaces ?? after?.policy?.allowedPluginMarketplaces;
check(
  'rejected writes left the stored list unchanged',
  JSON.stringify(afterList) === JSON.stringify(ownList),
  JSON.stringify(afterList),
);

const empty = await put(admin, []);
const emptyEff = await effective(admin);
check(
  'empty list stays empty (none allowed)',
  empty.status === 200 &&
    Array.isArray(emptyEff?.allowedPluginMarketplaces) &&
    emptyEff.allowedPluginMarketplaces.length === 0,
  JSON.stringify(emptyEff?.allowedPluginMarketplaces),
);
const cleared = await put(admin, null);
const clearedEff = await effective(admin);
check(
  'null means no restriction',
  cleared.status === 200 && (clearedEff?.allowedPluginMarketplaces ?? null) === null,
  JSON.stringify(clearedEff?.allowedPluginMarketplaces ?? null),
);

const restore = await put(admin, ['https://m.example']);
check('list set again before member test', restore.status === 200, `HTTP ${restore.status}`);

const memberPassword = `Qa-${randomBytes(18).toString('base64url')}-9a`;
const created = await call('POST', '/users', {
  token: admin,
  body: {
    email: `qa-f081-${stamp}@claw.local`,
    username: `qa-f081-${stamp}`,
    password: memberPassword,
  },
});
const memberId = data(created)?.id ?? data(created)?.user?.id;
check(
  'create local test member user',
  created.status === 201 && Boolean(memberId),
  `HTTP ${created.status}`,
);
if (memberId) {
  const added = await call('POST', `/agent/organizations/${orgId}/members`, {
    token: admin,
    body: { userId: memberId, role: 'MEMBER' },
  });
  check('add as MEMBER', added.status === 201, `HTTP ${added.status}`);
  try {
    // An admin-made account must change its password before anything else answers it (ADR-265).
    const nextPassword = `Qa-${randomBytes(18).toString('base64url')}-9a`;
    const changed = await call('PATCH', '/users/me/password', {
      token: await login(`qa-f081-${stamp}@claw.local`, memberPassword),
      body: { currentPassword: memberPassword, newPassword: nextPassword },
    });
    if (changed.status >= 300) throw new Error(`password change HTTP ${changed.status}`);
    const member = await login(`qa-f081-${stamp}@claw.local`, nextPassword);
    const refused = await put(member, ['https://evil.example']);
    check(
      'RBAC: a MEMBER cannot change the policy',
      refused.status === 403,
      `HTTP ${refused.status}`,
    );
    const seen = await effective(member);
    check(
      'member reads the effective allowlist',
      JSON.stringify(seen?.allowedPluginMarketplaces) === JSON.stringify(['https://m.example']),
      JSON.stringify(seen?.allowedPluginMarketplaces),
    );
  } catch (error) {
    check('member sign-in for RBAC test', false, String(error.message));
  }
  const removed = await call('DELETE', `/users/${memberId}`, { token: admin });
  console.log(`cleanup: delete test user HTTP ${removed.status}`);
}
const anon = await call('PUT', `/agent/organizations/${orgId}/policy`, {
  body: { allowedPluginMarketplaces: [] },
});
check('unauthenticated write refused', anon.status === 401, `HTTP ${anon.status}`);
const done = await put(admin, null);
console.log(
  `cleanup: clear allowlist HTTP ${done.status}; org id ${orgId} (name QA F081 ${stamp}) left as local test data`,
);
console.log(`TOTAL ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
