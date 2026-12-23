import type { IncomingMessage } from 'node:http';

import { isIncidentEventsJson } from '../incident-events-body.utility';

const request = (method: string, url: string, type?: string): IncomingMessage =>
  ({ method, url, headers: { 'content-type': type } }) as unknown as IncomingMessage;

const PATH = '/api/v1/incidents/events';

describe('isIncidentEventsJson', () => {
  it.each([
    ['application/json', PATH],
    ['Application/JSON; charset=utf-8', PATH],
    // The added query is part of the signed path, so it must still reach the signature check as raw bytes.
    ['application/json', `${PATH}?x=1`],
  ])('keeps %s on %s raw', (type, url) => {
    expect(isIncidentEventsJson(request('POST', url, type))).toBe(true);
  });

  it.each([
    ['POST', PATH, 'text/plain'],
    ['POST', PATH, 'multipart/form-data; boundary=x'],
    ['POST', PATH, undefined],
    ['PUT', PATH, 'application/json'],
    ['POST', '/api/v1/incidents/keys', 'application/json'],
  ])('leaves %s %s (%s) alone', (method, url, type) => {
    expect(isIncidentEventsJson(request(method, url, type))).toBe(false);
  });
});
