/**
 * Which budget a 429 came out of. nginx does not log the zone that refused, so the route decides:
 * the most specific `limit_req` zone of the matching location in `infra/nginx/locations.conf`
 * (a test fails when a zone there is missing here).
 */
import type { ParsedNginxAccessLine } from '../../watchers/log/types';

/**
 * `edge`: nginx's request limiter. `connections`: nginx's per-address connection cap.
 * `service`: nginx passed the request on and the service itself answered 429.
 */
export type RateLimitLayer = 'edge' | 'connections' | 'service';

export interface RateLimitHit {
  budget: string;
  layer: RateLimitLayer;
}

interface RouteBudget {
  budget: string;
  route: RegExp;
  /** The zone counts only POSTs (`$auth_post_key`) or only non-reads (`$payment_write_key`). */
  methods?: 'post' | 'write';
}

const READ_METHODS: readonly string[] = ['GET', 'HEAD', 'OPTIONS'];
export const CONNECTION_BUDGET = 'per_ip_conn';
export const GENERAL_BUDGET = 'claw_general';

/** First match wins, so a narrow route comes before the prefix that holds it. */
export const ROUTE_BUDGETS: readonly RouteBudget[] = [
  { budget: 'auth_signup', route: /^\/api\/v1\/auth\/register$/, methods: 'post' },
  { budget: 'auth_login', route: /^\/api\/v1\/auth\/login$/, methods: 'post' },
  { budget: 'auth_bot_check', route: /^\/api\/v1\/auth\/bot-check\/challenge$/, methods: 'post' },
  { budget: 'auth_routes', route: /^\/api\/v1\/auth/, methods: 'post' },
  { budget: 'auth_routes', route: /^\/api\/v1\/agent\/auth\//, methods: 'post' },
  { budget: 'agent_api', route: /^\/api\/v1\/agent/ },
  { budget: 'incident_ingest', route: /^\/api\/v1\/incidents/ },
  { budget: 'chat_send', route: /^\/api\/v1\/chat-messages$/ },
  { budget: 'chat_thread_search', route: /^\/api\/v1\/chat-messages\/thread\/[^/]+\/search$/ },
  { budget: 'research_deep_jobs', route: /^\/api\/v1\/research\/deep\/jobs$/ },
  { budget: 'research_deep_share', route: /^\/api\/v1\/research\/deep\/shared\/?$/i },
  { budget: 'public_feedback', route: /^\/api\/v1\/feedback\/public$/ },
  { budget: 'client_logs', route: /^\/api\/v1\/client-logs/, methods: 'post' },
  { budget: 'payment_webhooks', route: /^\/api\/v1\/payments\/webhooks/ },
  { budget: 'watchdog_check', route: /^\/api\/v1\/watchdog-check$/ },
  { budget: 'display_currency', route: /^\/api\/v1\/billing\/display-currency/ },
  {
    budget: 'payment_writes',
    route: /^\/api\/v1\/(?:payments|billing|admin\/billing|admin\/payment-gateways)/,
    methods: 'write',
  },
];

const STATIC_ASSET =
  /^\/(?:_next\/static|marketing|workers|worklets|fonts)\/|^\/[^/]+\.(?:png|jpe?g|webp|avif|svg|ico|woff2?|css|js)$/i;

function counts(methods: RouteBudget['methods'], method: string): boolean {
  if (methods === 'post') return method === 'POST';
  if (methods === 'write') return !READ_METHODS.includes(method);
  return true;
}

export function edgeBudgetFor(method: string, target: string, crawlerVerdict: string): string {
  const path = target.split('?')[0] ?? '';
  const own = ROUTE_BUDGETS.find(
    (entry) => entry.route.test(path) && counts(entry.methods, method),
  );
  if (own) return own.budget;
  if (crawlerVerdict === 'verified') return 'claw_crawler';
  return STATIC_ASSET.test(path) ? 'claw_static' : GENERAL_BUDGET;
}

/** null for any request that was not answered 429. */
export function classifyRateLimit(line: ParsedNginxAccessLine): RateLimitHit | null {
  if (line.status !== 429) return null;
  const budget = edgeBudgetFor(line.method, line.path, line.crawlerVerdict);
  const { edge } = line;
  if (edge === undefined) return { budget, layer: 'edge' };
  if (edge.upstreamStatus !== '') return { budget, layer: 'service' };
  // nginx answered by itself: either a request budget refused, or the connection cap did.
  return edge.limitReqStatus.startsWith('REJECTED')
    ? { budget, layer: 'edge' }
    : { budget: CONNECTION_BUDGET, layer: 'connections' };
}
