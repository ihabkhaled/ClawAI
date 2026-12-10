export type MatchedWatchdogAlertsRoute =
  | { kind: 'list' }
  | { kind: 'ack'; id: string }
  | { kind: 'alert-detail'; id: string }
  | { kind: 'heartbeats' }
  | { kind: 'actions' }
  | { kind: 'events' }
  | { kind: 'heartbeat-history' }
  | { kind: 'insights' }
  | { kind: 'alerts-search' }
  | { kind: 'actions-search' }
  | { kind: 'export' }
  | null;

const ACK_PATH_PATTERN = /^\/api\/admin\/watchdog\/alerts\/([^/]+)\/ack$/;
/** Alert ids are UUIDs, so `alerts/search` can never be read as an id. */
const DETAIL_PATH_PATTERN = /^\/api\/admin\/watchdog\/alerts\/([0-9a-f]+-[0-9a-f-]{1,60})$/;

/** Pure route matcher — no `node:http` dependency, so it is testable without a live server. */
export function matchWatchdogAlertsRoute(
  method: string,
  pathname: string,
): MatchedWatchdogAlertsRoute {
  if (method === 'GET' && pathname === '/api/admin/watchdog/alerts') {
    return { kind: 'list' };
  }
  if (method === 'GET' && pathname === '/api/admin/watchdog/heartbeats') {
    return { kind: 'heartbeats' };
  }
  if (method === 'GET' && pathname === '/api/admin/watchdog/actions') {
    return { kind: 'actions' };
  }
  if (method === 'GET' && pathname === '/api/admin/watchdog/events') {
    return { kind: 'events' };
  }
  if (method === 'GET' && pathname === '/api/admin/watchdog/heartbeats/history') {
    return { kind: 'heartbeat-history' };
  }
  if (method === 'GET' && pathname === '/api/admin/watchdog/insights') {
    return { kind: 'insights' };
  }
  if (method === 'GET' && pathname === '/api/admin/watchdog/alerts/search') {
    return { kind: 'alerts-search' };
  }
  if (method === 'GET' && pathname === '/api/admin/watchdog/actions/search') {
    return { kind: 'actions-search' };
  }
  if (method === 'GET' && pathname === '/api/admin/watchdog/export') {
    return { kind: 'export' };
  }
  const detailId = DETAIL_PATH_PATTERN.exec(pathname)?.[1];
  if (method === 'GET' && detailId !== undefined) {
    return { kind: 'alert-detail', id: detailId };
  }
  const ackMatch = ACK_PATH_PATTERN.exec(pathname);
  if (method === 'POST' && ackMatch !== null) {
    const rawId = ackMatch[1];
    return { kind: 'ack', id: rawId === undefined ? '' : decodeURIComponent(rawId) };
  }
  return null;
}
