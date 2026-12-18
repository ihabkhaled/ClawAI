#!/usr/bin/env node
// The stand-ins for the services around research-service, for the chaos, load and abuse lanes. Plain Node, no dependency.
//   auth-service     :4001  entitlements, and the Deep research allowance (admit, settle, snapshot) with a LEDGER that can
//                           tell a double charge from a single one
//   connector        :4003  the model's base URL and key
//   routing-service  :4004  which model fills each role, and its published price
//   file-service     :4006  answers 404 to everything (no media is read in these lanes)
//   model            :9300  the e2e lane's fake OpenAI-compatible model (gpt-fake-good, gpt-fake-fail, ...)
//   control          :9400  GET /state, POST /reset, POST /mode, POST /users
// The user's tier comes from the id prefix: admin-, pro-, free-, paid- (no monthly count, credit only), off- (plan off).
// Nothing here is a real credential. The ledger rules mirror auth-service's contract (CONTRACTS section 3):
// admit and settle are idempotent on (userId, requestId); the first settlement wins; a contradicting second one is counted.
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createModelServer } from '../deep-research-e2e/fake-model.mjs';

const readBody = async (req) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? {} : JSON.parse(text);
};
const send = (res, status, body) => {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
  });
  res.end(text);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BASE_PRICE = 1_000_000;
const TIERS = {
  admin: { exempt: true, limit: null, credit: 0 },
  pro: { exempt: false, limit: 50, credit: 0 },
  free: { exempt: false, limit: 1, credit: 0 },
  paid: { exempt: false, limit: 0, credit: 5_000_000 },
  off: { exempt: false, limit: 0, credit: 0, planOff: true },
};
const tierOf = (userId) => TIERS[String(userId).split('-')[0]] ?? TIERS.free;

export function createFakes() {
  const state = {
    /** `${userId}|${requestId}` -> { userId, requestId, outcome, price, state: HELD|CONSUMED|RELEASED, charged } */
    holds: new Map(),
    credit: new Map(),
    log: [],
    contradictions: [],
    calls: { admit: 0, settle: 0, entitlements: 0, other: 0 },
    mode: {
      authDown: false,
      authLatencyMs: 0,
      modelCandidate: 'gpt-fake-good',
      modelDown: false,
      priceMicroUsd: BASE_PRICE,
      priceAfterSnapshot: null,
    },
    seen: new Map(),
  };
  const price = () => state.mode.priceMicroUsd;
  const creditOf = (userId) => state.credit.get(userId) ?? tierOf(userId).credit;
  const usedOf = (userId) =>
    [...state.holds.values()].filter(
      (hold) => hold.userId === userId && hold.state !== 'RELEASED' && hold.outcome === 'INCLUDED',
    ).length;

  function snapshot(userId) {
    const tier = tierOf(userId);
    const used = usedOf(userId);
    return {
      size: 'STANDARD',
      limit: tier.limit,
      used,
      remaining: tier.limit === null ? null : Math.max(0, tier.limit - used),
      priceMicroUsd: price(),
      creditAvailableMicroUsd: creditOf(userId),
      exempt: tier.exempt === true,
      blockedBy: tier.planOff === true ? 'PLAN_OFF' : null,
    };
  }

  function admit({ userId, requestId, confirmedPaid }) {
    state.calls.admit += 1;
    const key = `${userId}|${requestId}`;
    const known = state.holds.get(key);
    const tier = tierOf(userId);
    const base = (outcome, reason) => ({
      outcome,
      reason,
      size: 'STANDARD',
      priceMicroUsd: price(),
      limit: tier.limit,
      used: usedOf(userId),
      remaining: tier.limit === null ? null : Math.max(0, tier.limit - usedOf(userId)),
      creditAvailableMicroUsd: creditOf(userId),
    });
    if (known !== undefined) {
      if (known.state === 'RELEASED')
        return { status: 409, body: { code: 'DEEP_RESEARCH_REQUEST_RELEASED' } };
      return { status: 200, body: base(known.outcome, null) };
    }
    if (tier.planOff === true) return { status: 200, body: base('REFUSED', 'PLAN_OFF') };
    let outcome = 'REFUSED';
    if (tier.exempt) outcome = 'EXEMPT';
    else if (tier.limit === null || usedOf(userId) < tier.limit) outcome = 'INCLUDED';
    else if (creditOf(userId) >= price())
      outcome = confirmedPaid === true ? 'PAID' : 'NEEDS_CONSENT';
    if (outcome === 'REFUSED') return { status: 200, body: base('REFUSED', 'NO_CREDIT_OR_LIMIT') };
    if (outcome === 'NEEDS_CONSENT') return { status: 200, body: base('NEEDS_CONSENT', null) };
    state.holds.set(key, { userId, requestId, outcome, price: price(), state: 'HELD', charged: 0 });
    if (outcome === 'PAID') state.credit.set(userId, creditOf(userId) - price());
    return { status: 200, body: base(outcome, null) };
  }

  function settle({ userId, requestId, settlement }) {
    state.calls.settle += 1;
    const hold = state.holds.get(`${userId}|${requestId}`);
    if (hold === undefined) {
      if (settlement === 'RELEASE') return { status: 200, body: { ok: true, nothingHeld: true } };
      return { status: 404, body: { code: 'DEEP_RESEARCH_REQUEST_UNKNOWN' } };
    }
    if (hold.state === 'HELD') {
      if (settlement === 'CONSUME') {
        hold.state = 'CONSUMED';
        hold.charged += 1;
      } else {
        hold.state = 'RELEASED';
        if (hold.outcome === 'PAID') state.credit.set(userId, creditOf(userId) + hold.price);
      }
      return { status: 200, body: { ok: true } };
    }
    const same = (hold.state === 'CONSUMED') === (settlement === 'CONSUME');
    if (!same)
      state.contradictions.push({ userId, requestId, first: hold.state, then: settlement });
    return { status: 200, body: { ok: true, repeat: true } };
  }

  function entitlements(userId) {
    state.calls.entitlements += 1;
    const tier = tierOf(userId);
    const admin = tier.exempt === true;
    return {
      userId,
      role: admin ? 'ADMIN' : 'USER',
      isAdmin: admin,
      permissions: admin ? [] : ['RESEARCH_USE'],
      hasPaygCredit: creditOf(userId) > 0,
      plan: {
        id: `plan-${String(userId).split('-')[0]}`,
        slug: String(userId).split('-')[0],
        name: 'Fake plan',
        isTrial: false,
        trialEndsAt: null,
        isTrialExpired: false,
        limits: {},
        featureGates: { allowResearchMode: tier.planOff !== true },
      },
    };
  }

  async function auth(req, res) {
    if (state.mode.authLatencyMs > 0) await sleep(state.mode.authLatencyMs);
    if (state.mode.authDown) return req.destroy();
    const path = new URL(req.url, 'http://auth').pathname;
    state.log.push({ at: Date.now(), method: req.method, path });
    if (state.log.length > 2000) state.log.shift();
    if (!String(req.headers.authorization ?? '').startsWith('Service ')) {
      return send(res, 401, { message: 'service token required' });
    }
    let match = /\/internal\/users\/([^/]+)\/entitlements$/u.exec(path);
    if (match !== null) return send(res, 200, entitlements(decodeURIComponent(match[1])));
    if (path.endsWith('/internal/deep-research/admit') && req.method === 'POST') {
      const out = admit(await readBody(req));
      return send(res, out.status, out.body);
    }
    if (path.endsWith('/internal/deep-research/settle') && req.method === 'POST') {
      const out = settle(await readBody(req));
      return send(res, out.status, out.body);
    }
    match = /\/internal\/deep-research\/allowance\/([^/]+)$/u.exec(path);
    if (match !== null) {
      const body = snapshot(decodeURIComponent(match[1]));
      // A price that moves right after the person's price was read: the admit that follows sees the new one.
      if (state.mode.priceAfterSnapshot !== null) {
        state.mode.priceMicroUsd = state.mode.priceAfterSnapshot;
        state.mode.priceAfterSnapshot = null;
      }
      return send(res, 200, body);
    }
    state.calls.other += 1;
    state.seen.set(path, (state.seen.get(path) ?? 0) + 1);
    return send(res, 200, {});
  }

  function routing(req, res) {
    const path = new URL(req.url, 'http://routing').pathname;
    if (state.mode.modelDown) return req.destroy();
    if (/\/assistant-models\/[^/]+\/candidates$/u.test(path))
      return send(res, 200, [{ provider: 'GEMINI', modelAlias: state.mode.modelCandidate }]);
    if (path.includes('/router-models/costs/'))
      return send(res, 200, {
        isPriced: true,
        isFallbackRate: false,
        inputPerMillionMicroUsd: 100_000,
        outputPerMillionMicroUsd: 400_000,
      });
    return send(res, 404, {});
  }

  function connector(req, res) {
    return send(res, 200, { apiKey: 'fake-key-ok', baseUrl: 'http://drfin-fakes:9300' });
  }

  async function control(req, res) {
    const url = new URL(req.url, 'http://control');
    if (url.pathname === '/state') {
      const holds = [...state.holds.values()];
      return send(res, 200, {
        holds,
        charged: holds.filter((hold) => hold.state === 'CONSUMED').length,
        doubleCharged: holds.filter((hold) => hold.charged > 1).length,
        contradictions: state.contradictions,
        calls: state.calls,
        mode: state.mode,
        unknownPaths: Object.fromEntries(state.seen),
        credit: Object.fromEntries(state.credit),
      });
    }
    if (url.pathname === '/reset' && req.method === 'POST') {
      state.holds.clear();
      state.credit.clear();
      state.contradictions.length = 0;
      state.log.length = 0;
      state.seen.clear();
      state.calls = { admit: 0, settle: 0, entitlements: 0, other: 0 };
      state.mode.priceMicroUsd = BASE_PRICE;
      state.mode.priceAfterSnapshot = null;
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/mode' && req.method === 'POST') {
      Object.assign(state.mode, await readBody(req));
      return send(res, 200, state.mode);
    }
    if (url.pathname === '/log') return send(res, 200, state.log.slice(-200));
    return send(res, 404, {});
  }

  const wrap = (handler) => (req, res) =>
    Promise.resolve(handler(req, res)).catch((error) => {
      console.error('fake error', error?.message);
      if (!res.headersSent) send(res, 500, { error: 'fake failure' });
      else res.destroy();
    });
  return {
    state,
    auth: wrap(auth),
    routing: wrap(routing),
    connector: wrap(connector),
    control: wrap(control),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fakes = createFakes();
  const listen = (port, handler) => http.createServer(handler).listen(port, '0.0.0.0');
  listen(4001, fakes.auth);
  listen(4003, fakes.connector);
  listen(4004, fakes.routing);
  listen(4006, (req, res) => send(res, 404, {}));
  listen(9400, fakes.control);
  createModelServer().listen(9300, '0.0.0.0');
  console.log(
    'drfin fakes up: auth 4001, connector 4003, routing 4004, file 4006, model 9300, control 9400',
  );
  const stop = () => process.exit(0);
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
