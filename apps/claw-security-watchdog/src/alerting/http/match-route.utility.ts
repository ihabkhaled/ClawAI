export type MatchedWatchdogAlertsRoute =
  | { kind: 'list' }
  | { kind: 'ack'; id: string }
  | { kind: 'heartbeats' }
  | { kind: 'actions' }
  | { kind: 'events' }
  | { kind: 'heartbeat-history' }
  | { kind: 'insights' }
  | null;

const ACK_PATH_PATTERN = /^\/api\/admin\/watchdog\/alerts\/([^/]+)\/ack$/;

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
  const ackMatch = ACK_PATH_PATTERN.exec(pathname);
  if (method === 'POST' && ackMatch !== null) {
    const rawId = ackMatch[1];
    return { kind: 'ack', id: rawId === undefined ? '' : decodeURIComponent(rawId) };
  }
  return null;
}
