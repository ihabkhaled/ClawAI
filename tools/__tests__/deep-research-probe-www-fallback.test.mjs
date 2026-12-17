// Deep research probe: a name with no address at the apex is tried once on `www.` before the site is called dead.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { probeSite } from '../../scripts/qa/deep-research-catalog/lib/probe-site.mjs';
import { fastOptions, longText } from './helpers/probe-fixtures.mjs';

const answer = (url, status, body = '', contentType = 'text/html') => ({
  url,
  finalUrl: url,
  status,
  contentType,
  body,
  bytes: body.length,
  truncated: false,
  redirects: 0,
  ms: 1,
  robots: { verdict: 'ALLOWED', rule: null },
  error: null,
});
const noAddress = (url) => ({
  ...answer(url, 0),
  error: { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND' },
});
const page = `<html><head><title>Example Daily</title></head><body><p>${longText(900)}</p></body></html>`;

/** A fake client: the listed hosts answer the home page, every other host has no address, every other path is 404. */
function fakeClient(liveHosts) {
  const asked = [];
  return {
    asked,
    get: (url) => {
      asked.push(url);
      const { host, pathname } = new URL(url);
      if (!liveHosts.includes(host)) {
        return Promise.resolve(noAddress(url));
      }
      return Promise.resolve(pathname === '/' ? answer(url, 200, page) : answer(url, 404));
    },
    robotsFor: () => Promise.resolve({ verdict: 'ALLOWED' }),
  };
}
const summaryOf = (rows) => rows.find((row) => row.kind === 'site');

describe('probe-site www fallback', () => {
  test('reads the site on www when only the www name has an address, with one home row', async () => {
    const client = fakeClient(['www.example-daily.test']);
    const rows = await probeSite(
      { domain: 'example-daily.test', sourceType: 'news' },
      { client, options: fastOptions() },
    );
    assert.equal(summaryOf(rows).verdict === 'DEAD', false);
    assert.equal(summaryOf(rows).homeOutcome, 'READ');
    const homeRows = rows.filter((row) => row.kind === 'probe' && row.slot === 'home');
    assert.equal(homeRows.length, 1);
    assert.match(homeRows[0].url, /^https:\/\/www\.example-daily\.test\//u);
    assert.deepEqual(client.asked.slice(0, 2), [
      'https://example-daily.test/',
      'https://www.example-daily.test/',
    ]);
  });

  test('stays DEAD when neither name has an address, after exactly one extra request', async () => {
    const client = fakeClient([]);
    const rows = await probeSite(
      { domain: 'gone.test', sourceType: 'news' },
      { client, options: fastOptions() },
    );
    assert.equal(summaryOf(rows).homeOutcome, 'DEAD');
    assert.equal(client.asked.filter((url) => url.startsWith('https://')).length, 2);
  });

  test('does not try www when the apex answers, or when a base address was given', async () => {
    const live = fakeClient(['example-daily.test']);
    await probeSite(
      { domain: 'example-daily.test', sourceType: 'news' },
      { client: live, options: fastOptions() },
    );
    assert.ok(!live.asked.some((url) => url.includes('//www.')));

    const fixed = fakeClient([]);
    await probeSite(
      { domain: 'x.test', baseUrl: 'https://x.test', sourceType: 'news' },
      { client: fixed, options: fastOptions() },
    );
    assert.ok(!fixed.asked.some((url) => url.includes('//www.')));
  });
});
