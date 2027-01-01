import { and, or } from '@prisma/orm-postgres/orm-client';
import type { OrExpr } from '@prisma/orm-postgres/relational-core/ast';
import type { Expression } from '@prisma/orm-family-sql/relational-core/expression';

import { recordGet } from '../../../common/utilities';
import { DeploymentType, RouterProvider } from '../../../generated/prisma';
import { DEPLOYMENT_KEY_SEPARATOR } from '../constants/deployment-seed.constants';
import {
  CONNECTOR_PROVIDER_TO_ROUTER_PROVIDER,
  DISCOVERY_METADATA_SOURCE,
} from '../constants/model-discovery.constants';
import type { DiscoveredModel, KeyedModel, ModelImportRow } from '../types/model-discovery.types';

export function inChunks<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

/** One condition per provider, not per model. */
export function byProvider(
  keys: ReadonlyArray<{ provider: string; modelKey: string }>,
): Array<{ provider: string; modelKey: { in: string[] } }> {
  const grouped = new Map<string, string[]>();
  for (const { provider, modelKey } of keys) {
    grouped.set(provider, [...(grouped.get(provider) ?? []), modelKey]);
  }
  return [...grouped].map(([provider, modelKeys]) => ({ provider, modelKey: { in: modelKeys } }));
}

/** A filter for the rows that hold any of these (provider, modelKey) pairs; none when the list is empty. */
export function matchesKeys(
  model: KeyedModel,
  keys: ReadonlyArray<{ provider: string; modelKey: string }>,
): OrExpr | Expression<{ codecId: 'pg/bool@1'; nullable: boolean }> {
  return or(
    ...byProvider(keys).map(({ provider, modelKey }) =>
      and(model.provider.eq(provider), model.modelKey.in(modelKey.in)),
    ),
  );
}

export function registryKey(row: { provider: string; modelKey: string }): string {
  return JSON.stringify([row.provider, row.modelKey]);
}

/** What one listed model stores; null when no router provider can call it. */
export function toImportRow(model: DiscoveredModel): ModelImportRow | null {
  const mapped = recordGet(CONNECTOR_PROVIDER_TO_ROUTER_PROVIDER, model.provider.toUpperCase());
  const isRuntimeCompatible = model.adapterFamily === 'OPENAI_COMPATIBLE';
  const provider = mapped ?? (isRuntimeCompatible ? RouterProvider.CUSTOM_OPENAI_COMPATIBLE : null);
  if (!provider || model.modelKey.trim().length === 0) return null;

  const runtimeProviderKey = isRuntimeCompatible ? model.provider.toUpperCase() : null;
  const limits = {
    contextWindowTokens: model.contextWindowTokens ?? null,
    maxOutputTokens: model.maxOutputTokens ?? null,
    metadataSource: DISCOVERY_METADATA_SOURCE,
  };
  return {
    definition: {
      provider: model.provider,
      modelKey: model.modelKey,
      displayName: model.displayName,
      family: model.family ?? null,
      ...limits,
    },
    deployment: {
      deploymentKey: [provider, runtimeProviderKey ?? '', model.modelKey, 'connector'].join(
        DEPLOYMENT_KEY_SEPARATOR,
      ),
      provider,
      runtimeProviderKey,
      providerModelId: model.modelKey,
      deploymentType: DeploymentType.CLOUD_API,
      ...limits,
    },
  };
}
