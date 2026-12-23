import type { DeadlineServer } from '../../types/body-read-deadline.types';
import { applyBodyReadDeadline, isDeadlineServer } from '../body-read-deadline.utility';

describe('applyBodyReadDeadline (ADV-056, threat F07)', () => {
  it('limits the whole request, headers and body, to the given seconds', () => {
    const server: DeadlineServer = { requestTimeout: 300_000, headersTimeout: 60_000 };

    applyBodyReadDeadline(server, 15);

    expect(server.requestTimeout).toBe(15_000);
    expect(server.headersTimeout).toBe(15_000);
  });

  it('never makes the header time longer than the request time', () => {
    const server: DeadlineServer = { requestTimeout: 300_000, headersTimeout: 5_000 };

    applyBodyReadDeadline(server, 30);

    expect(server.requestTimeout).toBe(30_000);
    expect(server.headersTimeout).toBe(5_000);
  });

  it('never turns the deadline off: zero or a fraction is one second at least', () => {
    const server: DeadlineServer = { requestTimeout: 300_000, headersTimeout: 60_000 };

    applyBodyReadDeadline(server, 0);

    expect(server.requestTimeout).toBe(1000);
  });
});

describe('isDeadlineServer', () => {
  it.each([
    [{ requestTimeout: 1, headersTimeout: 1 }, true],
    [{ requestTimeout: 1 }, false],
    [{ requestTimeout: '1', headersTimeout: 1 }, false],
    [null, false],
    ['server', false],
  ])('%j is %s', (value, expected) => {
    expect(isDeadlineServer(value)).toBe(expected);
  });
});
