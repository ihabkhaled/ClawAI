import { describe, expect, it } from 'vitest';
import { classifyHttpOutcome } from '../classify-outcome';
import { outcomeClassOf } from '../attack-outcome.constants';

const answered = (status: number, path = '/missing', crawlerVerdict = 'none'): string =>
  classifyHttpOutcome({ status, path, crawlerVerdict });

describe('classifyHttpOutcome', () => {
  it.each([
    [200, 'served'],
    [201, 'served'],
    [204, 'served'],
    [206, 'served'],
    [301, 'redirected'],
    [308, 'redirected'],
    [400, 'refused'],
    [401, 'refused'],
    [403, 'refused'],
    [405, 'refused'],
    [404, 'not-found'],
    [429, 'rate-limited'],
    [444, 'refused-at-edge'],
    [500, 'server-error'],
    [502, 'server-error'],
  ])('reads %i as %s', (status, outcome) => {
    expect(answered(status)).toBe(outcome);
  });

  it('reads a 404 for a scanner path as refused by nginx itself', () => {
    expect(answered(404, '/@fs/etc/passwd?raw')).toBe('refused-at-edge');
  });

  it('reads a 403 for a fake crawler as refused at the edge', () => {
    expect(answered(403, '/en', 'fake')).toBe('refused-at-edge');
  });

  it.each([0, Number.NaN, 101, 999])('never reads status %s as safe', (status) => {
    expect(answered(status)).toBe('unknown');
    expect(outcomeClassOf('unknown')).toBe('unknown');
  });

  it('folds every answer without content into one alert class', () => {
    expect(outcomeClassOf('refused-at-edge')).toBe('no-content');
    expect(outcomeClassOf('rate-limited')).toBe('no-content');
    expect(outcomeClassOf('redirected')).toBe('no-content');
    expect(outcomeClassOf('served')).toBe('served');
  });
});

describe('classifyHttpOutcome with access log v2', () => {
  const logged = (
    status: number,
    upstreamStatus: string,
    scannerProbe = false,
    path = '/missing',
    upstreamAddr = upstreamStatus === '' ? '' : '10.0.0.2:4001',
  ): string =>
    classifyHttpOutcome({
      status,
      path,
      crawlerVerdict: 'none',
      edge: { upstreamStatus, upstreamAddr, scannerProbe },
    });

  it('trusts probe=1 over the path rules', () => {
    expect(logged(404, '', true)).toBe('refused-at-edge');
  });

  it('reads a 4xx with no upstream as nginx saying no', () => {
    expect(logged(404, '')).toBe('refused-at-edge');
    expect(logged(403, '')).toBe('refused-at-edge');
    expect(logged(400, '')).toBe('refused-at-edge');
  });

  it('reads a 4xx from a service as reached, even on a scanner-looking path', () => {
    expect(logged(404, '404', false, '/@fs/etc/passwd')).toBe('not-found');
    expect(logged(401, '401')).toBe('refused');
  });

  it('never calls a client that gave up while a service was working a refusal', () => {
    expect(logged(499, '', false, '/x', '10.0.0.2:4001')).toBe('unknown');
  });

  it('calls it refused at the edge only when no service was ever asked', () => {
    expect(logged(499, '', false, '/x', '')).toBe('refused-at-edge');
  });

  it('never turns content, a failure or a bad status into a refusal', () => {
    expect(logged(200, '', true)).toBe('served');
    expect(logged(502, '')).toBe('server-error');
    expect(logged(429, '')).toBe('rate-limited');
    expect(logged(0, '', true)).toBe('unknown');
  });
});
