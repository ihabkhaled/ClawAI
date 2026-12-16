import { researchSettingsRegistry } from '../../settings/research.settings';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../__tests__/support/settings-reader.helper';
import {
  DEFAULT_RESEARCH_TUNABLES,
  ensureDeadlineOrder,
  readResearchSetting,
  readResearchTunables,
} from '../research-tunables.utility';

const { settings } = researchSettingsRegistry;

describe('readResearchTunables', () => {
  it('serves the seeded defaults with no reader', () => {
    expect(DEFAULT_RESEARCH_TUNABLES.mergedResultsCap).toBe(16);
    expect(DEFAULT_RESEARCH_TUNABLES.resultsPerProvider).toEqual({
      search: 10,
      fetch: 10,
      extract: 10,
    });
    expect(DEFAULT_RESEARCH_TUNABLES.fetchTopN).toBe(12);
    expect(DEFAULT_RESEARCH_TUNABLES.fetchPhaseDeadlineMs).toBe(30_000);
    expect(DEFAULT_RESEARCH_TUNABLES.runWorkDeadlineMs).toBe(52_000);
    expect(DEFAULT_RESEARCH_TUNABLES.useProviderContent).toBe(true);
    expect(DEFAULT_RESEARCH_TUNABLES.depthBudgets).toHaveLength(6);
    expect(DEFAULT_RESEARCH_TUNABLES.googleBudgets).toHaveLength(6);
    expect(DEFAULT_RESEARCH_TUNABLES.googleBudgets[1]).toEqual({ queries: 1, primaryPages: 2 });
  });

  it('takes a stored value (a change takes effect) and a default when the row goes away', async () => {
    const rows = [
      storedRow('research.search.mergedResultsCap', '30'),
      storedRow('research.depth.pages1', '20'),
    ];
    const reader = await createLoadedSettingsReader(async () => rows);
    const tunables = readResearchTunables(reader);
    expect(tunables.mergedResultsCap).toBe(30);
    expect(tunables.depthBudgets[1]).toEqual({ queries: 2, fetchTopN: 20 });
    rows.length = 0;
    await reader.refresh();
    expect(readResearchTunables(reader).mergedResultsCap).toBe(16);
  });

  it('falls back to the default (never throws) when a stored value is out of range', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.search.mergedResultsCap', '3'),
      storedRow('research.pages.concurrency', '99'),
    ]);
    const tunables = readResearchTunables(reader);
    expect(tunables.mergedResultsCap).toBe(16);
    expect(tunables.fetchConcurrency).toBe(6);
  });

  it('never asks extract for fewer results than search-only, even when stored that way', () => {
    const reader = {
      get: (definition: { key: string; default: unknown }) => {
        const stored: Record<string, number> = {
          'research.search.resultsSearchOnly': 14,
          'research.search.resultsSearchAndExtract': 6,
        };
        return stored[definition.key] ?? definition.default;
      },
    };
    const tunables = readResearchTunables(reader as never);
    expect(tunables.resultsPerProvider.search).toBe(14);
    expect(tunables.resultsPerProvider.extract).toBe(14);
  });

  it('serves the default when the reader throws', () => {
    const reader = {
      get: () => {
        throw new Error('settings down');
      },
    };
    expect(readResearchSetting(reader as never, settings.mergedResultsCap)).toBe(16);
    expect(readResearchTunables(reader as never)).toEqual(DEFAULT_RESEARCH_TUNABLES);
  });
});

describe('ensureDeadlineOrder (deadline invariants)', () => {
  it('leaves the defaults alone', () => {
    expect(ensureDeadlineOrder(30_000, 52_000)).toEqual({ phaseMs: 30_000, runMs: 52_000 });
  });

  it('never lets the run end before the page phase plus extraction time', () => {
    const { phaseMs, runMs } = ensureDeadlineOrder(45_000, 46_000);
    expect(phaseMs).toBe(45_000);
    expect(runMs).toBeGreaterThanOrEqual(phaseMs + 6_000);
  });

  it('never lets the run pass what chat waits for, and the phase never passes the run', () => {
    const { phaseMs, runMs } = ensureDeadlineOrder(45_000, 99_000);
    expect(runMs).toBeLessThanOrEqual(53_500);
    expect(phaseMs).toBeLessThanOrEqual(runMs);
  });

  it('holds for every pair the registry bounds allow', () => {
    for (const phase of [10_000, 30_000, 45_000]) {
      for (const run of [45_000, 52_000, 53_500]) {
        const result = ensureDeadlineOrder(phase, run);
        expect(result.phaseMs).toBeLessThanOrEqual(result.runMs);
        expect(result.runMs).toBeLessThanOrEqual(53_500);
        expect(result.runMs + 1_500).toBeLessThanOrEqual(60_000 - 5_000); // CHAT_RESEARCH_WAIT_MS minus the 5 s margin
      }
    }
  });
});
