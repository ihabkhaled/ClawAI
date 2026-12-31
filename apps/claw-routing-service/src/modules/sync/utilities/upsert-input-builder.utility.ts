import { ModelLifecycle } from '../../../generated/prisma';
import { resolveParameterCount } from '../../router-models/utilities/model-parameter-count.utility';
import { type ModelIntelligenceEnrichment } from '../../router-models/types/model-intelligence.types';
import {
  type RouterModelRegistryCreate,
  type RouterModelRegistryUpdate,
} from '../../router-models/types/router-model-registry.types';
import { SYNC_BASE_FIELDS, SYNC_OPTIONAL_TYPED_FIELDS } from '../constants/sync.constants';
import { type UpstreamModelSnapshot } from '../types/sync.types';

/// The size columns this snapshot can fill (ADR-234): the local runtime's own
/// report, else a maker-published count, else the count the maker's own name
/// states. Empty when none applies, so an UPDATE never writes NULL over a count
/// an earlier sync or an admin set.
export function parameterCountColumns(
  upstream: UpstreamModelSnapshot,
): Record<string, number | null> {
  const count = resolveParameterCount({
    modelKey: upstream.modelKey,
    runtimeText: upstream.parameterCount,
  });
  if (count === null) return {};
  return {
    parameterCountBillions: count.totalBillions,
    activeParameterCountBillions: count.activeBillions,
  };
}

/// Builds the `create` half of the upsert input — everything we know about
/// the upstream model plus the enrichment block.
export function buildCreateInput(
  upstream: UpstreamModelSnapshot,
  enrichmentEntriesMap: Record<string, unknown>,
  sizeColumns: Record<string, number | null> = {},
): RouterModelRegistryCreate {
  return {
    provider: upstream.provider,
    modelKey: upstream.modelKey,
    displayName: upstream.displayName,
    family: upstream.family ?? null,
    isLocal: upstream.isLocal ?? false,
    lifecycle: ModelLifecycle.ACTIVE,
    modalitiesIn: upstream.modalitiesIn ?? [],
    modalitiesOut: upstream.modalitiesOut ?? [],
    contextWindowTokens: upstream.contextWindowTokens ?? null,
    maxOutputTokens: upstream.maxOutputTokens ?? null,
    inputCostPer1M: upstream.inputCostPer1M ?? null,
    outputCostPer1M: upstream.outputCostPer1M ?? null,
    ...(upstream.qualityTier !== undefined ? { qualityTier: upstream.qualityTier } : {}),
    ...(upstream.privacySupport !== undefined ? { privacySupport: upstream.privacySupport } : {}),
    ...sizeColumns,
    ...enrichmentEntriesMap,
  };
}

/// Builds the `update` half of the upsert input. Honors `protectedFields`
/// (per-field admin pins) and applies the enrichment block. Caller is
/// expected to have already stripped override-protected enrichment keys
/// via `mergeEnrichmentRespectingOverrides`.
export function buildUpdateInput(
  upstream: UpstreamModelSnapshot,
  protectedFields: ReadonlySet<string>,
  enrichmentEntriesMap: Record<string, unknown>,
  sizeColumns: Record<string, number | null> = {},
): RouterModelRegistryUpdate {
  const upstreamMap = upstream as unknown as Record<string, unknown>;
  const update: Record<string, unknown> = {};
  for (const spec of SYNC_BASE_FIELDS) {
    if (protectedFields.has(spec.key)) continue;
    update[spec.key] = applyFallback(spec.key, upstreamMap[spec.key], spec.nullable);
  }
  const optionalKeys = new Set<string>(SYNC_OPTIONAL_TYPED_FIELDS);
  Object.assign(
    update,
    Object.fromEntries(
      Object.entries(upstreamMap).filter(
        ([key, value]) => optionalKeys.has(key) && value !== undefined && !protectedFields.has(key),
      ),
    ),
  );
  // An admin who pinned the total owns the whole size: a table's active share beside an
  // admin's total would be two sources in one label.
  const sizeUpdate = protectedFields.has('parameterCountBillions')
    ? {}
    : Object.fromEntries(Object.entries(sizeColumns).filter(([key]) => !protectedFields.has(key)));
  Object.assign(update, sizeUpdate, enrichmentEntriesMap);
  if (Object.keys(enrichmentEntriesMap).length > 0) update.lastEnrichedAt = new Date();
  return update as RouterModelRegistryUpdate;
}

/// Picks the keys of a `ModelIntelligenceEnrichment` block that have
/// defined values. Caller is expected to have already stripped
/// override-protected keys.
export function enrichmentEntries(
  enrichment: ModelIntelligenceEnrichment,
): Record<string, unknown> {
  const map = enrichment as Record<string, unknown>;
  const out: Record<string, unknown> = Object.fromEntries(
    Object.entries(map).filter(([, value]) => value !== undefined),
  );
  return out;
}

function applyFallback(key: string, value: unknown, nullable: boolean): unknown {
  if (value !== undefined) return value;
  if (key === 'modalitiesIn' || key === 'modalitiesOut') return [];
  return nullable ? null : value;
}
