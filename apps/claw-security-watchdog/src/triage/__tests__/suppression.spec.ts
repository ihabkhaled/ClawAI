import { beforeEach, describe, expect, it } from 'vitest';
import { TAMPER_SOURCE } from '../../explorer/severity.constants';
import { ATTACK_OUTCOMES, NO_CONTENT_OUTCOMES } from '../../outcome/attack-outcome.constants';
import {
  applySuppression,
  clearSuppressionCache,
  isSuppressed,
  loadActiveSuppressions,
} from '../suppression';
import { SUPPRESSION_CACHE_MS } from '../triage.constants';
import type { SuppressionRule, SuppressionSubject } from '../triage.types';
import { FakeTriageRepository } from './support/fake-triage-repository';

const NOW = new Date('2026-12-10T12:00:00.000Z');

const rule = (overrides: Partial<SuppressionRule> = {}): SuppressionRule => ({
  id: 'rule-1',
  kind: 'attack-signature',
  source: null,
  pathPrefix: null,
  reason: 'our own scanner',
  authorId: 'admin-1',
  createdAt: NOW,
  expiresAt: new Date(NOW.getTime() + 3_600_000),
  revokedAt: null,
  revokedBy: null,
  hits: 0,
  ...overrides,
});

const subject = (overrides: Partial<SuppressionSubject> = {}): SuppressionSubject => ({
  kind: 'attack-signature',
  source: '192.0.2.10',
  path: '/search?q=1',
  outcome: 'refused',
  ...overrides,
});

describe('isSuppressed', () => {
  it.each(NO_CONTENT_OUTCOMES)('covers a %s request', (outcome) => {
    expect(isSuppressed([rule()], subject({ outcome }), NOW)).toBe('rule-1');
  });

  it.each(ATTACK_OUTCOMES.filter((outcome) => !NO_CONTENT_OUTCOMES.includes(outcome)))(
    'never covers a %s outcome',
    (outcome) => {
      expect(isSuppressed([rule()], subject({ outcome }), NOW)).toBeNull();
    },
  );

  it('never covers an outcome it does not know', () => {
    expect(isSuppressed([rule()], subject({ outcome: 'something-new' }), NOW)).toBeNull();
    expect(isSuppressed([rule()], subject({ outcome: '' }), NOW)).toBeNull();
  });

  it('covers an alert that is not about an HTTP request', () => {
    expect(isSuppressed([rule()], subject({ outcome: null, path: null }), NOW)).toBe('rule-1');
  });

  it('never covers the tamper source, even with a rule naming it', () => {
    const rules = [rule(), rule({ source: TAMPER_SOURCE })];
    expect(isSuppressed(rules, subject({ source: TAMPER_SOURCE, outcome: null }), NOW)).toBeNull();
  });

  it('respects kind, source and path prefix', () => {
    const scoped = [rule({ source: '192.0.2.10', pathPrefix: '/search' })];
    expect(isSuppressed(scoped, subject(), NOW)).toBe('rule-1');
    expect(isSuppressed(scoped, subject({ kind: 'path-sweep' }), NOW)).toBeNull();
    expect(isSuppressed(scoped, subject({ kind: null }), NOW)).toBeNull();
    expect(isSuppressed(scoped, subject({ source: '192.0.2.11' }), NOW)).toBeNull();
    expect(isSuppressed(scoped, subject({ path: '/admin' }), NOW)).toBeNull();
    expect(isSuppressed(scoped, subject({ path: null }), NOW)).toBeNull();
  });

  it('ignores expired and revoked rules', () => {
    expect(isSuppressed([rule({ expiresAt: NOW })], subject(), NOW)).toBeNull();
    expect(isSuppressed([rule({ revokedAt: NOW })], subject(), NOW)).toBeNull();
  });
});

describe('loadActiveSuppressions and applySuppression', () => {
  let repository: FakeTriageRepository;
  const later = new Date(NOW.getTime() + SUPPRESSION_CACHE_MS);

  beforeEach(async () => {
    clearSuppressionCache();
    repository = new FakeTriageRepository();
    await repository.insertSuppression(rule());
  });

  it('caches for a short time only', async () => {
    expect(await loadActiveSuppressions(repository, NOW)).toHaveLength(1);
    repository.rules.clear();
    expect(await loadActiveSuppressions(repository, NOW)).toHaveLength(1);
    expect(await loadActiveSuppressions(repository, later)).toHaveLength(0);
  });

  it('suppresses nothing when the rules cannot be read, and retries next time', async () => {
    await loadActiveSuppressions(repository, NOW);
    repository.failReads = true;
    expect(await loadActiveSuppressions(repository, later)).toEqual([]);
    expect(await applySuppression(subject(), repository, later)).toBe(false);
    repository.failReads = false;
    expect(await loadActiveSuppressions(repository, later)).toHaveLength(1);
  });

  it('counts a hit only when it suppresses', async () => {
    expect(await applySuppression(subject(), repository, NOW)).toBe(true);
    expect(await applySuppression(subject({ outcome: 'served' }), repository, NOW)).toBe(false);
    expect(repository.rules.get('rule-1')?.hits).toBe(1);
  });

  it('still suppresses when the hit cannot be counted', async () => {
    repository.addSuppressionHit = async () => {
      throw new Error('write failed');
    };
    expect(await applySuppression(subject(), repository, NOW)).toBe(true);
  });
});
