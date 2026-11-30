import { allowedModelKeys, type UserEntitlements } from '@claw/shared-entitlements';

import { RoutingMode } from '../../../generated/prisma';
import { RUNTIME_V2_AUTO_ROUTE_SENTINEL } from '../constants/runtime-v2-routing.constants';
import {
  type RuntimeV2AutoPlanFields,
  type RuntimeV2RoutingSelection,
} from '../types/runtime-v2-routing.types';

export function isAutoRouteSentinel(value: string): boolean {
  return value.trim().toUpperCase() === RUNTIME_V2_AUTO_ROUTE_SENTINEL;
}

/**
 * What routing needs to keep an AUTO run inside the plan: the same four fields
 * a web send publishes on `message.created`.
 */
export function runtimeV2AutoPlanFields(entitlements: UserEntitlements): RuntimeV2AutoPlanFields {
  return {
    allowedModels: allowedModelKeys(entitlements),
    modelAccessMode: entitlements.modelAccessMode,
    allowedCostClasses: entitlements.allowedCostClasses ?? [],
    // ADR-162: the dearest model the free requests cover. null = no limit.
    freeModelPriceCap: entitlements.freeCreditMaxModelOutputMicroUsd ?? null,
  };
}

/**
 * Runtime V2 used to publish every start as `MANUAL_MODEL` with the client's
 * provider and model forced verbatim. When the client asked for automatic
 * routing it sends the `AUTO` sentinel, so the platform pinned a connector
 * literally named `AUTO`, the connector lookup failed, and the run terminated
 * before the model was ever called. A sentinel on either half means "route".
 */
export function resolveRuntimeRouting(provider: string, model: string): RuntimeV2RoutingSelection {
  if (isAutoRouteSentinel(provider) || isAutoRouteSentinel(model)) {
    return { routingMode: RoutingMode.AUTO };
  }
  return {
    routingMode: RoutingMode.MANUAL_MODEL,
    provider,
    model,
    allowedModels: [`${provider}/${model}`],
  };
}
