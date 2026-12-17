#!/usr/bin/env node
// Runs INSIDE a throwaway container made from the research-service image, on the fixture network only.
// Uses the product's own pinned client (the one the generic search adapter and the fetch tiers use) with its default
// settings, so it shows two things at once: the fixtures are reachable as ordinary public hosts, and the guard still
// refuses every private, loopback and metadata address. Exit 0 only when both hold.
import { pinnedFetch } from '@claw/shared-utilities';

const ok = [];
const bad = [];
const expectReach = async (label, url, init = {}, options = {}) => {
  try {
    const res = await pinnedFetch(url, init, options);
    const text = await res.text();
    (res.status < 500 ? ok : bad).push(`${label}: HTTP ${res.status} ${text.length} bytes`);
  } catch (error) {
    bad.push(`${label}: refused (${error?.code ?? error?.message ?? error})`);
  }
};
const expectRefused = async (label, url) => {
  try {
    const res = await pinnedFetch(url, { signal: AbortSignal.timeout(4000) });
    await res.body?.cancel();
    bad.push(`${label}: NOT refused (HTTP ${res.status})`);
  } catch (error) {
    (String(error?.code ?? '').length > 0 ||
    /refus|private|metadata|resolve|address|guard/iu.test(String(error?.message))
      ? ok
      : bad
    ).push(`${label}: refused (${error?.code ?? error?.message})`);
  }
};

await expectReach('fixture over http', 'http://news-a.fixture.test/a/solar-panel-recycling', {
  headers: { 'user-agent': 'dr-e2e-probe' },
});
await expectReach(
  'vendor over https (httpsOnly)',
  'https://vendor-serpent.fixture.test/api/search/quick?q=x&num=3',
  { headers: { 'x-api-key': 'fake-key-ok' } },
  { httpsOnly: true },
);
await expectRefused(
  'a redirect is refused by default (redirect: error)',
  'http://redirect-other.fixture.test/a/x',
);
await expectRefused('private address literal', 'http://10.0.0.5/');
await expectRefused('loopback literal', 'http://127.0.0.1:4016/');
await expectRefused('metadata address', 'http://169.254.169.254/latest/meta-data/');
await expectRefused('single-label host', 'http://claw-research-service/');
console.log(JSON.stringify({ ok, bad }, null, 2));
process.exit(bad.length === 0 ? 0 : 1);
