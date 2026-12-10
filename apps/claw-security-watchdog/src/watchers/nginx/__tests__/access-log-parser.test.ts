import { describe, expect, it } from 'vitest';

import { parseNginxAccessLine } from '../access-log-parser';

const HEAD =
  '192.0.2.7 - - [10/Dec/2026:10:08:03 +0000] "GET /api/v1/health HTTP/2.0" 200 12 "-" "curl/8"';

describe('nginx watcher access log parser', () => {
  it.each([
    `${HEAD} crawler= verdict=none`,
    `${HEAD} rid=abc rt=0.001 ust="200" uaddr="10.0.0.2:4001" host="example.test" rlen=90 probe=0 limit=PASSED crawler= verdict=none`,
  ])('reads old and new lines alike %#', (line) => {
    expect(parseNginxAccessLine(line)).toMatchObject({
      remoteAddr: '192.0.2.7',
      method: 'GET',
      path: '/api/v1/health',
      status: 200,
      bytesSent: 12,
      userAgent: 'curl/8',
    });
  });
});
