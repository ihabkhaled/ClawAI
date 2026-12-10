import { describe, expect, it } from 'vitest';
import { parseNginxAccessLine } from '../../watchers/log/parsers/nginx-access-log.parser';
import type { ParsedNginxAccessLine } from '../../watchers/log/types';
import { toHttpEvidence } from '../http-evidence';

function parsed(tail: string): ParsedNginxAccessLine {
  const line = parseNginxAccessLine(
    `192.0.2.7 - - [10/Dec/2026:10:08:03 +0000] "GET /x HTTP/2.0" 200 12 "-" "curl/8" ${tail}`,
  );
  if (!line) throw new Error('sample line did not parse');
  return line;
}

describe('toHttpEvidence, access log v2', () => {
  it('names the request, the service, the host and the time taken', () => {
    const evidence = toHttpEvidence(
      parsed(
        'rid=abc123 rt=0.250 ust="200" uaddr="10.0.0.2:4001" host="example.test" rlen=90 probe=0 limit=PASSED crawler= verdict=none',
      ),
    );
    expect(evidence).toMatchObject({
      requestId: 'abc123',
      upstream: '10.0.0.2:4001',
      host: 'example.test',
      requestTime: 0.25,
    });
  });

  it('caps the host, which the client chose', () => {
    const evidence = toHttpEvidence(
      parsed(
        `rid=a rt=0 ust="-" uaddr="-" host="${'h'.repeat(5_000)}" rlen=1 probe=0 limit=- crawler= verdict=none`,
      ),
    );
    expect(evidence.host?.length).toBeLessThan(400);
    expect(evidence).not.toHaveProperty('upstream');
  });

  it('adds nothing for an old line', () => {
    const evidence = toHttpEvidence(parsed('crawler= verdict=none'));
    for (const key of ['requestId', 'upstream', 'host', 'requestTime']) {
      expect(evidence).not.toHaveProperty(key);
    }
  });
});
