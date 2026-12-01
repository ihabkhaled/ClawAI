// The local stack hot-reloads a shared working tree, so a service can be down for
// a minute while someone else edits it. A case measured then says nothing about
// research quality: wait for the stack, and re-run a case it disturbed.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const PROBE_PATHS = ['/research/search-providers', '/chat-threads?limit=1'];

export async function probeStack(client) {
  for (const path of PROBE_PATHS) {
    try {
      const res = await client.api('GET', path, undefined, { retries: 0 });
      if (!res.ok) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Resolves once research and chat answered `streak` probes in a row. Returns the
 * milliseconds waited; throws after `timeoutMs` (bounded, never loops forever).
 */
export async function waitForStack(
  client,
  { timeoutMs = 600_000, intervalMs = 5000, streak = 2, wait = sleep, now = Date.now } = {},
) {
  const started = now();
  let good = 0;
  for (;;) {
    good = (await probeStack(client)) ? good + 1 : 0;
    if (good >= streak) return now() - started;
    if (now() - started > timeoutMs)
      throw new Error(`stack not healthy after ${Math.round(timeoutMs / 1000)} s`);
    await wait(good > 0 ? 1000 : intervalMs);
  }
}

/** A 5xx the gateway made, with no product error code: the service was not there. */
export function isGatewayFailure(reply) {
  if (reply?.ok || ![502, 503, 504].includes(reply?.status)) return false;
  const body = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? '');
  return !/"code":/u.test(body);
}

/** Runs one request; if the service was not there, waits for it and asks once more. */
export async function retryThroughRestart(request, waitUntilHealthy) {
  const first = await request();
  if (!isGatewayFailure(first)) return first;
  await waitUntilHealthy();
  return request();
}

/** Restart counts of every pass of a run, added up; null stays "not readable". */
export function addCounts(before, now) {
  const out = { ...(before ?? {}) };
  for (const [name, count] of Object.entries(now)) {
    out[name] = count === null || out[name] === null ? null : (out[name] ?? 0) + count;
  }
  return out;
}

/** The test user's own allowance ran out: every later case would fail the same way. */
export function isQuotaError(text) {
  return /\bQUOTA_[A-Z_]*EXCEEDED\b|PLAN_DAILY_MESSAGE_LIMIT_EXCEEDED/u.test(String(text ?? ''));
}

/** Research was started and produced nothing at all: the shape an outage leaves. */
export function isEmptyResearch(row) {
  return row.status === 'scored' && row.researchRan === true && row.sources === 0;
}
