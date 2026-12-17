// Helpers for the scripted lanes: the fixture world's control port, test users, the research routes and the wallet.
import { adminToken, call, login } from './api.mjs';
import { env, sleep } from './util.mjs';
import { loadUsers } from '../seed-users.mjs';

export const CONTROL = env('DR_E2E_CONTROL', 'http://127.0.0.1:9099');
export const MODEL = { provider: 'OPENAI', model: 'gpt-fake-good' };
export const TERMINAL = new Set(['COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'CANCELLED']);

export async function control(path, method = 'GET', body) {
  const res = await fetch(`${CONTROL}${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return res.json();
}
export const setWorld = (mode) => control('/mode', 'POST', mode);
export const resetWorld = (all = false) => control(`/reset${all ? '?all=1' : ''}`, 'POST');

const tokens = new Map();
let admin = null;
export async function asAdmin() {
  admin ??= await adminToken();
  return admin;
}
/** A signed-in session for a seeded user. Sessions are cached; `fresh` makes a second login (a second tab). */
export async function session(key, fresh = false) {
  if (!fresh && tokens.has(key)) return tokens.get(key);
  const user = loadUsers()[key];
  if (user === undefined) throw new Error(`no seeded user ${key}: run seed-users.mjs`);
  const { token } = await login(user.email, user.password);
  const entry = { token, id: user.id, key };
  if (!fresh) tokens.set(key, entry);
  return entry;
}

export const eligibility = (s) => call('GET', '/research/deep/eligibility', { token: s.token });
/**
 * Starts a job. A stack that still has the old start body (before dr-admission) is strict: it asks for
 * `acknowledgeUsage` and refuses `model`, `focus` and `confirmed*`. Answer that once, so the same lane also runs
 * against it (the answers then show what main does today).
 */
export async function startJob(s, body = {}) {
  let payload = { topic: 'solar panel recycling', model: MODEL, ...body };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await call('POST', '/research/deep/jobs', { token: s.token, body: payload });
    if (res.status !== 400) return res;
    const refused = new Set(
      [...res.text.matchAll(/Unrecognized key: \\?"(\w+)\\?"/gu)].map((match) => match[1]),
    );
    const next = Object.fromEntries(Object.entries(payload).filter(([key]) => !refused.has(key)));
    if (res.text.includes('acknowledgeUsage')) next.acknowledgeUsage = true;
    if (JSON.stringify(next) === JSON.stringify(payload)) return res;
    payload = next;
  }
  return call('POST', '/research/deep/jobs', { token: s.token, body: payload });
}
export const getJob = (s, id) => call('GET', `/research/deep/jobs/${id}`, { token: s.token });
export const listJobs = (s, query = '') =>
  call('GET', `/research/deep/jobs${query}`, { token: s.token });
export const cancelJob = (s, id) =>
  call('POST', `/research/deep/jobs/${id}/cancel`, { token: s.token });
export const deleteJob = (s, id) => call('DELETE', `/research/deep/jobs/${id}`, { token: s.token });
export const jobIdOf = (res) => res.json?.id ?? res.json?.job?.id ?? res.json?.data?.id ?? null;

export async function wallet(userId) {
  const res = await call('GET', `/admin/credit/wallets/${userId}`, { token: await asAdmin() });
  return { available: res.json?.availableMicroUsd, reserved: res.json?.reservedMicroUsd };
}
export async function adminSettings(patch) {
  return call('PATCH', '/research/deep/admin', { token: await asAdmin(), body: patch });
}
/** Sets a plan's monthly Deep research number (null = unlimited, 0 = off). Returns false when the stack has no such field. */
export async function setPlanCap(slug, cap) {
  const token = await asAdmin();
  const plans = (await call('GET', '/admin/plans', { token })).json ?? [];
  const plan = plans.find((candidate) => candidate.slug === slug);
  if (plan === undefined || !('deepResearchJobsPerMonth' in plan)) return false;
  const res = await call('PATCH', `/admin/plans/${plan.id}`, {
    token,
    body: { deepResearchJobsPerMonth: cap },
  });
  return res.status < 300;
}
export async function planCap(slug) {
  const plans = (await call('GET', '/admin/plans', { token: await asAdmin() })).json ?? [];
  return plans.find((candidate) => candidate.slug === slug)?.deepResearchJobsPerMonth;
}

export async function waitTerminal(s, id, { timeoutMs = 20 * 60_000, everyMs = 4000 } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const res = await getJob(s, id);
    const status = res.json?.status;
    if (TERMINAL.has(status)) return res.json;
    if (Date.now() > until)
      throw new Error(`job ${id} still ${status} after ${Math.round(timeoutMs / 1000)}s`);
    await sleep(everyMs);
  }
}
export async function waitStatus(s, id, wanted, { timeoutMs = 60_000, everyMs = 1000 } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const res = await getJob(s, id);
    if (wanted.includes(res.json?.status)) return res.json;
    if (Date.now() > until)
      throw new Error(`job ${id} is ${res.json?.status}, wanted ${wanted.join('/')}`);
    await sleep(everyMs);
  }
}
