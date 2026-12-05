import type { WatchdogHttpMethod, WatchdogRoute } from '../types/http-route.types.js';

/**
 * Matches `pathSegments` against a route's `segments` (a leading `:` marks a
 * param). Plain segment-by-segment comparison — no regex, so there is no
 * backtracking risk no matter how the path is shaped.
 */
export function matchWatchdogRoute(
  routes: readonly WatchdogRoute[],
  method: string,
  pathSegments: readonly string[],
): { route: WatchdogRoute; params: Record<string, string> } | undefined {
  for (const route of routes) {
    if (route.method !== (method as WatchdogHttpMethod)) {
      continue;
    }
    if (route.segments.length !== pathSegments.length) {
      continue;
    }
    const params: Record<string, string> = {};
    let matched = true;
    for (let index = 0; index < route.segments.length; index += 1) {
      // `index` is this loop's own bounded counter, never a request-derived key.
      // eslint-disable-next-line security/detect-object-injection
      const routeSegment = route.segments[index] as string;
      // eslint-disable-next-line security/detect-object-injection
      const actualSegment = pathSegments[index] as string;
      if (routeSegment.startsWith(':')) {
        params[routeSegment.slice(1)] = decodeURIComponent(actualSegment);
      } else if (routeSegment !== actualSegment) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return { route, params };
    }
  }
  return undefined;
}
