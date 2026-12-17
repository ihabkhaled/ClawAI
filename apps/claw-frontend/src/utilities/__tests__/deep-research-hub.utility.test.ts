import { describe, expect, it } from 'vitest';

import { DeepResearchAvailability } from '@/enums/deep-research.enum';
import { deepResearchHubEn } from '@/lib/i18n/locales/deep-research-hub/en';
import {
  DEEP_RESEARCH_STATE_KEYS,
  hubLinksOf,
  isReady,
  readinessOf,
} from '@/utilities/deep-research-hub.utility';

const lookup = (key: string): string =>
  key
    .split('.')
    .slice(1)
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown>)[part],
      deepResearchHubEn,
    ) as string;

const t = (key: string, params?: Record<string, unknown>): string =>
  Object.entries(params ?? {}).reduce(
    (out, [name, value]) => out.replace(`{${name}}`, String(value)),
    lookup(key),
  );

const ready = {
  availability: DeepResearchAvailability.EVERYONE,
  worker: { seenAt: '2026-12-18T09:59:40.000Z', alive: true },
  keys: { stored: 2, total: 3 },
  models: { set: 3, total: 3 },
};

describe('the Deep research launch checklist', () => {
  it('is ready only when keys, models, worker and the switch are all in place', () => {
    const checks = readinessOf(ready, t, 'en');
    expect(checks.map((check) => [check.id, check.state])).toEqual([
      ['keys', 'ok'],
      ['models', 'ok'],
      ['worker', 'ok'],
      ['switch', 'ok'],
    ]);
    expect(isReady(checks)).toBe(true);
    expect(checks[0]?.text).toBe('Vendor keys stored: 2 of 3 vendors');
    expect(checks[3]?.text).toBe('Main switch: Everyone');
  });

  it('says what is missing for each fact', () => {
    const checks = readinessOf(
      {
        availability: DeepResearchAvailability.ADMINS,
        worker: { seenAt: null, alive: false },
        keys: { stored: 0, total: 4 },
        models: { set: 2, total: 3 },
      },
      t,
      'en',
    );
    expect(checks.map((check) => check.state)).toEqual(['todo', 'todo', 'todo', 'todo']);
    expect(isReady(checks)).toBe(false);
    expect(checks[2]?.text).toBe('The job worker has not reported yet');
    expect(checks[3]?.text).toBe('Main switch: Admins only');
  });

  it('names when a silent worker was last heard', () => {
    const checks = readinessOf(
      { ...ready, worker: { seenAt: '2026-12-18T09:00:00.000Z', alive: false } },
      t,
      'en',
    );
    expect(checks[2]?.state).toBe('todo');
    expect(checks[2]?.text).toMatch(/^The job worker has been silent since .*2026/u);
  });

  it('reads "checking", never a wrong number, while a fact is still loading', () => {
    const checks = readinessOf(
      { availability: null, worker: null, keys: null, models: null },
      t,
      'en',
    );
    expect(checks.map((check) => check.state)).toEqual([
      'unknown',
      'unknown',
      'unknown',
      'unknown',
    ]);
    expect(isReady(checks)).toBe(false);
  });

  it('has a label for every state of the switch', () => {
    for (const state of Object.values(DeepResearchAvailability)) {
      expect(t(DEEP_RESEARCH_STATE_KEYS[state])).not.toBe('');
    }
  });
});

describe('where each part of Deep research is decided', () => {
  const links = hubLinksOf({
    t,
    locale: 'en',
    priceMicroUsd: 1_000_000,
    researchSettings: { count: 40, changed: 3 },
    models: { set: 2, total: 3 },
    keys: { stored: 1, total: 2 },
  });
  const byId = (id: string) => links.find((link) => link.id === id);

  it('links the price, the research registry, the models, keys, catalogue, dashboard and plans', () => {
    expect(links.map((link) => [link.id, link.href])).toEqual([
      ['price', '/admin/settings/auth'],
      ['researchSettings', '/admin/settings/research'],
      ['models', '/admin/smart-router'],
      ['keys', '/research/providers'],
      ['catalogue', '/research/platforms'],
      ['dashboard', '/research/deep-dashboard'],
      ['plans', '/admin/plans'],
    ]);
  });

  it('shows the current state of each', () => {
    expect(byId('price')?.value).toMatch(/1(\.00)?.* per job beyond the plan/u);
    expect(byId('researchSettings')?.value).toBe('40 settings, 3 changed from the default');
    expect(byId('models')?.value).toBe('2 of 3 set (Smart router, Assistant models)');
    expect(byId('keys')?.value).toBe('Keys stored: 1 of 2 vendors');
  });

  it('shows no state while one cannot be read', () => {
    const unknown = hubLinksOf({
      t,
      locale: 'en',
      priceMicroUsd: null,
      researchSettings: null,
      models: null,
      keys: null,
    });
    expect(unknown.filter((link) => link.value === null).map((link) => link.id)).toEqual([
      'price',
      'researchSettings',
      'models',
      'keys',
    ]);
  });
});
