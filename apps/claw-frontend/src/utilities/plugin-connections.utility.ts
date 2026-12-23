import {
  PLUGIN_CONNECTION_ERROR_FALLBACK_KEY,
  PLUGIN_CONNECTION_ERROR_KEYS,
} from '@/constants/plugin-connections.constants';
import { PluginConnectionsFilter } from '@/enums/plugin-connections-filter.enum';
import type { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';
import { PluginToolPermission } from '@/enums/plugin-tool-permission.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type {
  PluginConnectionGroup,
  PluginConnectionToolView,
  PluginConnectionView,
  PluginConnectionsFilters,
} from '@/types/plugin-connections.types';

/** Case-insensitive match on the platform's name and category. */
export function matchesConnectionSearch(connection: PluginConnectionView, q: string): boolean {
  const needle = q.trim().toLowerCase();
  return (
    needle === '' ||
    connection.name.toLowerCase().includes(needle) ||
    connection.category.toLowerCase().includes(needle)
  );
}

/** Applies the search, the category chip and the "connected only" switch. */
export function filterConnections(
  connections: readonly PluginConnectionView[],
  filters: PluginConnectionsFilters,
): PluginConnectionView[] {
  return connections.filter(
    (connection) =>
      matchesConnectionSearch(connection, filters.q) &&
      (filters.category === '' || connection.category === filters.category) &&
      (filters.show === PluginConnectionsFilter.All || connection.connected),
  );
}

/** Platforms by category, categories in A to Z order and platforms in A to Z order inside each. */
export function groupConnections(
  connections: readonly PluginConnectionView[],
): PluginConnectionGroup[] {
  const byCategory = new Map<string, PluginConnectionView[]>();
  for (const connection of connections) {
    byCategory.set(connection.category, [
      ...(byCategory.get(connection.category) ?? []),
      connection,
    ]);
  }
  return [...byCategory.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, items]) => ({
      category,
      items: [...items].sort((a, b) => a.name.localeCompare(b.name)),
    }));
}

/** The categories present in the list, for the chips. */
export function connectionCategories(connections: readonly PluginConnectionView[]): string[] {
  return [...new Set(connections.map((connection) => connection.category))].sort((a, b) =>
    a.localeCompare(b),
  );
}

/** Tools of one risk. */
export function toolsOfRisk(
  tools: readonly PluginConnectionToolView[],
  risk: PluginRiskLevel,
): PluginConnectionToolView[] {
  return tools.filter((tool) => tool.risk === risk);
}

/** True when every tool of that risk answers "always". An empty kind is never "on". */
export function isRiskAlways(
  tools: readonly PluginConnectionToolView[],
  risk: PluginRiskLevel,
): boolean {
  const matching = toolsOfRisk(tools, risk);
  return (
    matching.length > 0 && matching.every((tool) => tool.permission === PluginToolPermission.Always)
  );
}

/** The key for a failed connections call; anything unknown reads as the general sentence. */
export function pluginConnectionErrorKey(error: unknown): string {
  if (error instanceof ApiClientError && error.code !== undefined) {
    const key = Object.hasOwn(PLUGIN_CONNECTION_ERROR_KEYS, error.code)
      ? PLUGIN_CONNECTION_ERROR_KEYS[error.code]
      : undefined;
    if (key !== undefined) {
      return key;
    }
  }
  return PLUGIN_CONNECTION_ERROR_FALLBACK_KEY;
}
