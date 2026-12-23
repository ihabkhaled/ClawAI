import { describe, expect, it } from 'vitest';

import { ALLOWED_EGRESS_SERVICES } from '../../network/allowed-egress.config';
import {
  DEFAULT_BACKEND_COMPOSE_SERVICES,
  DEFAULT_KNOWN_COMPOSE_SERVICES,
} from '../known-services';

describe('known compose services: research scraper tier', () => {
  it.each(['crawl4ai', 'flaresolverr', 'firecrawl-api', 'scraper-egress', 'research-browser'])(
    'lists %s once',
    (name) => {
      expect(DEFAULT_KNOWN_COMPOSE_SERVICES.filter((s) => s === name)).toHaveLength(1);
    },
  );

  it('has no duplicate names', () => {
    expect(new Set(DEFAULT_KNOWN_COMPOSE_SERVICES).size).toBe(
      DEFAULT_KNOWN_COMPOSE_SERVICES.length,
    );
  });

  it('keeps research-browser out of the backend list and the egress allow-list (it exits only through scraper-egress)', () => {
    expect(DEFAULT_BACKEND_COMPOSE_SERVICES).not.toContain('research-browser');
    expect(
      ALLOWED_EGRESS_SERVICES.some((r) => r.containerPattern.includes('research-browser')),
    ).toBe(false);
  });
});

describe('known compose services: deep research worker', () => {
  it('knows research-worker as a backend service, once', () => {
    expect(DEFAULT_KNOWN_COMPOSE_SERVICES.filter((s) => s === 'research-worker')).toHaveLength(1);
    expect(DEFAULT_BACKEND_COMPOSE_SERVICES).toContain('research-worker');
  });

  it('lets the worker reach the same outside hosts research-service does', () => {
    expect(ALLOWED_EGRESS_SERVICES.some((r) => r.containerPattern === 'claw-research-worker')).toBe(
      true,
    );
  });
});

describe('known compose services: file conversion worker', () => {
  it('knows convert-worker as a backend service, once, so a root process in it is still reported', () => {
    expect(DEFAULT_KNOWN_COMPOSE_SERVICES.filter((s) => s === 'convert-worker')).toHaveLength(1);
    expect(DEFAULT_BACKEND_COMPOSE_SERVICES).toContain('convert-worker');
  });

  it('allows it no outside host at all', () => {
    expect(ALLOWED_EGRESS_SERVICES.some((r) => r.containerPattern.includes('convert'))).toBe(false);
  });
});
