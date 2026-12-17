import { type FetchStrategyKind } from '../../../generated/prisma';
import {
  FETCH_STRATEGY_DEFAULT_ENABLED,
  FETCH_STRATEGY_DEFAULT_TIER,
  FETCH_STRATEGY_DEFAULT_TIMEOUT_MS,
  SIDECAR_DEFAULT_BASE_URL,
} from '../constants/fetch-strategy.constants';

export type StrategyDefaults = {
  baseUrl: string | undefined;
  enabled: boolean;
  tier: number;
  timeoutMs: number;
};

/** The seeded default of one strategy kind, found by matching the table entries (never an indexed access). */
export function strategyDefaultsFor(kind: FetchStrategyKind): StrategyDefaults {
  const find = <V>(table: Partial<Record<FetchStrategyKind, V>>): V | undefined =>
    Object.entries(table).find(([key]) => key === kind)?.[1];
  const enabled = find(FETCH_STRATEGY_DEFAULT_ENABLED);
  const tier = find(FETCH_STRATEGY_DEFAULT_TIER);
  const timeoutMs = find(FETCH_STRATEGY_DEFAULT_TIMEOUT_MS);
  if (enabled === undefined || tier === undefined || timeoutMs === undefined) {
    throw new Error(`No default for fetch strategy ${kind}`);
  }
  return { baseUrl: find(SIDECAR_DEFAULT_BASE_URL), enabled, tier, timeoutMs };
}
