import type { IncomingMessage } from 'node:http';
import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import type { InsightsWindow } from '../explorer/explorer.types';
import { parseInsightsWindow } from '../explorer/query-params';
import type { SignalsOverview, SignalsReaderPort } from './signals-overview.types';
import { MongoSignalsReader } from './signals-reader';

export const SIGNALS_PATH = '/api/admin/watchdog/signals';

const HOUR_MS = 3_600_000;
const WINDOW_MS: Readonly<Record<InsightsWindow, number>> = {
  '24h': 24 * HOUR_MS,
  '7d': 7 * 24 * HOUR_MS,
  '30d': 30 * 24 * HOUR_MS,
};

export interface SignalsRouteDeps {
  reader?: SignalsReaderPort;
  sessions?: SessionStateLookup;
  now?: () => Date;
}

/** `GET /api/admin/watchdog/signals?window=24h|7d|30d`. Returns null for any other request. */
export async function routeSignals(
  request: IncomingMessage,
  url: URL,
  deps: SignalsRouteDeps = {},
): Promise<RouteResult | null> {
  if (request.method !== 'GET' || url.pathname !== SIGNALS_PATH) return null;
  const {
    reader = new MongoSignalsReader(),
    sessions = lookupSessionState,
    now = (): Date => new Date(),
  } = deps;
  await authenticateLiveAdmin(request.headers.authorization, sessions);
  const window = parseInsightsWindow(url.searchParams);
  // eslint-disable-next-line security/detect-object-injection -- `window` is one of three literals.
  const since = new Date(now().getTime() - WINDOW_MS[window]);
  const body: SignalsOverview = { window, ...(await reader.read(since)) };
  return { statusCode: 200, body };
}
