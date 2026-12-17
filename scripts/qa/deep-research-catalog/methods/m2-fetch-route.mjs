// M2: the product's own fetch route (research-service, POST /internal/research/fetch). Pluggable: it runs only when a
// local API address and the NAME of an environment variable that holds the service token are given on the command line.
// The token is read from the environment and never written to a row, a log or a report.

export function m2Availability(options) {
  if (!options.fetchApi) {
    return { enabled: false, reason: 'no --fetch-api address was given' };
  }
  if (!options.fetchTokenEnv || !process.env[options.fetchTokenEnv]) {
    return {
      enabled: false,
      reason: 'no --fetch-token-env was given, or that environment variable is empty',
    };
  }
  if (!options.fetchUserId) {
    return { enabled: false, reason: 'no --fetch-user-id was given' };
  }
  return { enabled: true, reason: null };
}

export async function runM2(ctx, slot, url) {
  const endpoint = `${ctx.options.fetchApi.replace(/\/+$/u, '')}/internal/research/fetch`;
  const host = new URL(url).host;
  const answer = await ctx.client.gate(host, async () => {
    const started = Date.now();
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Service ${process.env[ctx.options.fetchTokenEnv]}`,
        },
        body: JSON.stringify({ userId: ctx.options.fetchUserId, url }),
        signal: AbortSignal.timeout(ctx.options.timeoutMs * 3),
      });
      const json = response.ok ? await response.json() : null;
      return { status: response.status, json, ms: Date.now() - started };
    } catch (error) {
      return {
        status: 0,
        json: null,
        ms: Date.now() - started,
        error: error.name === 'TimeoutError' ? 'timeout' : 'unreachable',
      };
    }
  });
  const view = answer.json;
  const chars = typeof view?.content === 'string' ? view.content.length : 0;
  const read =
    view !== null &&
    chars >= ctx.options.minTextChars &&
    view.thinContent !== true &&
    view.archivedAt == null;
  ctx.rows.push({
    kind: 'probe',
    site: ctx.site.domain,
    method: 'M2',
    route: 'fetch-route',
    what: slot,
    slot,
    url,
    httpStatus: answer.status,
    outcome:
      view === null ? 'ERROR' : read ? 'READ' : view.archivedAt != null ? 'ARCHIVED' : 'THIN',
    reason:
      view === null
        ? (answer.error ?? `route_http_${answer.status}`)
        : read
          ? null
          : view.archivedAt != null
            ? 'archived_copy'
            : 'thin_page',
    textChars: chars,
    ms: answer.ms,
    servedBy: view?.servedBy ?? undefined,
    archived: view?.archivedAt != null ? true : undefined,
    reads: read ? [slot] : [],
    class: read ? 'LIVE' : null,
    evidence: view !== null && !read && chars > 0 ? true : undefined,
  });
}
