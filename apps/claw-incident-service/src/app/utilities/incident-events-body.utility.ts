import type { IncomingMessage } from 'node:http';

import {
  INCIDENT_EVENTS_METHOD,
  INCIDENT_EVENTS_PATH,
} from '../../modules/incidents/constants/incident-routes.constants';

/**
 * True for the one request whose body is kept as the exact bytes received: the signature covers those bytes, and
 * nothing may parse them before it is checked. Any other content type stays unread, and the route answers 415.
 */
export function isIncidentEventsJson(request: IncomingMessage): boolean {
  const [path] = (request.url ?? '').split('?');
  const [mediaType] = (request.headers['content-type'] ?? '').split(';');
  return (
    request.method === INCIDENT_EVENTS_METHOD &&
    path === INCIDENT_EVENTS_PATH &&
    mediaType?.trim().toLowerCase() === 'application/json'
  );
}
