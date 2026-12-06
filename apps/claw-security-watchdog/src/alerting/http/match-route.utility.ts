export type MatchedWatchdogAlertsRoute =
  | { kind: 'list' }
  | { kind: 'ack'; id: string }
  | { kind: 'heartbeats' }
  | { kind: 'actions' }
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
  const ackMatch = ACK_PATH_PATTERN.exec(pathname);
  if (method === 'POST' && ackMatch !== null) {
    const rawId = ackMatch[1];
    return { kind: 'ack', id: rawId === undefined ? '' : decodeURIComponent(rawId) };
  }
  return null;
}
