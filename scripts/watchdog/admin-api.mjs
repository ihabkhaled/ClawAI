// One call to the security watchdog's admin routes, shared by own-pass.mjs and block-ip.mjs.
// Reads OWN_PASS_BASE_URL (https, or http on localhost) and OWN_PASS_ADMIN_TOKEN (an admin access
// token) and prints neither.
const API_PATH = '/api/v1/admin/watchdog/';
const TIMEOUT_MS = 10_000; // invariant(wire): one small request from a developer's shell
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

// Only fixed-shape fields of a refusal are shown, so an answer can never make us print a secret.
function refusalText(status, answer) {
  const code = /^[A-Z_]{1,40}$/.exec(answer?.errorCode ?? '')?.[0];
  const reason = /^(?:Own-pass rejected|Not blocked): ([A-Za-z_-]{1,40})$/.exec(
    answer?.message ?? '',
  )?.[1];
  return ['refused', status, code, reason].filter(Boolean).join(' ');
}

/** Checks the environment first, so a bad setup fails before anything is signed or sent. */
export function adminApi(fail) {
  const base = process.env.OWN_PASS_BASE_URL ?? '';
  if (!URL.canParse(base)) fail('OWN_PASS_BASE_URL is missing or is not a URL');
  const url = new URL(base);
  const local = url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname);
  if (url.protocol !== 'https:' && !local) {
    fail('OWN_PASS_BASE_URL must use https (http only for localhost)');
  }
  const bearer = (process.env.OWN_PASS_ADMIN_TOKEN ?? '').trim();
  if (!/^[\w.-]+$/.test(bearer)) fail('OWN_PASS_ADMIN_TOKEN is missing or malformed');
  const root = `${url.origin}${url.pathname.replace(/\/+$/, '')}${API_PATH}`;

  return {
    async call(method, path, body) {
      let response;
      try {
        response = await fetch(new URL(path, root), {
          method,
          headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          redirect: 'error', // never carry the admin token anywhere else
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        // The underlying error names the host, so it is not repeated.
        fail('not sent: the watchdog could not be reached');
      }
      const answer = await response.json().catch(() => null);
      const refusal = response.status === 200 ? null : refusalText(response.status, answer);
      return { status: response.status, body: answer, refusal };
    },
  };
}
