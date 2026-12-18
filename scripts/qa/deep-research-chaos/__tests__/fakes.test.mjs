// The lanes judge money by the fake auth-service's ledger, so the ledger itself is tested here, with no docker.
// Run: node --test scripts/qa/deep-research-chaos/__tests__
import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { createFakes } from '../fakes.mjs';

async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}
const post = async (base, path, body) => {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { authorization: 'Service x', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
};
const ADMIT = '/api/v1/internal/deep-research/admit';
const SETTLE = '/api/v1/internal/deep-research/settle';

test('admit and settle are idempotent; the first settlement wins; a contradiction is counted', async () => {
  const fakes = createFakes();
  await withServer(fakes.auth, async (base) => {
    const body = { userId: 'pro-1', requestId: 'req-1', confirmedPaid: false };
    assert.equal((await post(base, ADMIT, body)).json.outcome, 'INCLUDED');
    assert.equal((await post(base, ADMIT, body)).json.outcome, 'INCLUDED');
    assert.equal(fakes.state.holds.size, 1);
    await post(base, SETTLE, { userId: 'pro-1', requestId: 'req-1', settlement: 'CONSUME' });
    await post(base, SETTLE, { userId: 'pro-1', requestId: 'req-1', settlement: 'CONSUME' });
    assert.equal(fakes.state.holds.get('pro-1|req-1').charged, 1);
    assert.equal(fakes.state.contradictions.length, 0);
    await post(base, SETTLE, { userId: 'pro-1', requestId: 'req-1', settlement: 'RELEASE' });
    assert.equal(fakes.state.contradictions.length, 1);
    assert.equal(fakes.state.holds.get('pro-1|req-1').state, 'CONSUMED');
  });
});

test('a paid start needs consent, takes the price once and gives it back on release', async () => {
  const fakes = createFakes();
  await withServer(fakes.auth, async (base) => {
    const ask = (confirmedPaid) =>
      post(base, ADMIT, { userId: 'paid-1', requestId: 'req-p', confirmedPaid });
    assert.equal((await ask(false)).json.outcome, 'NEEDS_CONSENT');
    assert.equal((await ask(true)).json.outcome, 'PAID');
    assert.equal(fakes.state.credit.get('paid-1'), 4_000_000);
    await post(base, SETTLE, { userId: 'paid-1', requestId: 'req-p', settlement: 'RELEASE' });
    assert.equal(fakes.state.credit.get('paid-1'), 5_000_000);
    assert.equal(
      (await post(base, ADMIT, { userId: 'paid-1', requestId: 'req-p', confirmedPaid: true }))
        .status,
      409,
    );
  });
});

test('a Free user has one included job; a plan-off user is refused; an unknown consume is a 404', async () => {
  const fakes = createFakes();
  await withServer(fakes.auth, async (base) => {
    assert.equal(
      (await post(base, ADMIT, { userId: 'free-1', requestId: 'a', confirmedPaid: false })).json
        .outcome,
      'INCLUDED',
    );
    assert.equal(
      (await post(base, ADMIT, { userId: 'free-1', requestId: 'b', confirmedPaid: false })).json
        .reason,
      'NO_CREDIT_OR_LIMIT',
    );
    assert.equal(
      (await post(base, ADMIT, { userId: 'off-1', requestId: 'c', confirmedPaid: false })).json
        .reason,
      'PLAN_OFF',
    );
    assert.equal(
      (await post(base, SETTLE, { userId: 'free-1', requestId: 'nope', settlement: 'CONSUME' }))
        .status,
      404,
    );
  });
});
