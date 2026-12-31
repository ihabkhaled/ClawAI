import {
  allowedModelKeys,
  planModelKey,
  planRefusedRows,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import { mediaProviderAliases } from '@claw/shared-utilities';

import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { RoutingMode } from '../../../generated/prisma';
import { RUNTIME_V2_ROUTING_MODE_CONFLICT_CODE } from '../constants/runtime-v2-admission.constants';
import { RUNTIME_V2_AUTO_ROUTE_SENTINEL } from '../constants/runtime-v2-routing.constants';
import {
  type CreditModelAccessFields,
  type RuntimeV2AutoPlanFields,
  type RuntimeV2RoutingSelection,
} from '../types/runtime-v2-routing.types';

export function isAutoRouteSentinel(value: string): boolean {
  return value.trim().toUpperCase() === RUNTIME_V2_AUTO_ROUTE_SENTINEL;
}

/** The models a plan row refuses as the main one, under every name of their provider: a no under any name wins. */
function refusedModelKeys(entitlements: UserEntitlements): string[] {
  return planRefusedRows(entitlements).flatMap(({ provider, model }) =>
    mediaProviderAliases(provider.trim().toUpperCase()).map((name) => planModelKey(name, model)),
  );
}

/**
 * Every `message.created` carries these, or routing swaps a model the user's bought credit opened, or picks one the
 * plan refuses: on a cost-class plan routing sees classes only, never the rows (ADR-350).
 */
export function creditModelAccessFields(
  entitlements: UserEntitlements | null,
): CreditModelAccessFields {
  if (entitlements === null) {
    return { deniedModels: [], creditUnlockedModels: [] };
  }
  return {
    deniedModels: [
      ...new Set([...(entitlements.hiddenModels ?? []), ...refusedModelKeys(entitlements)]),
    ],
    creditUnlockedModels: entitlements.creditUnlockedModels ?? [],
  };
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
    ...creditModelAccessFields(entitlements),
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
export function resolveRuntimeRouting(
  provider: string,
  model: string,
  requestedMode?: RoutingMode,
): RuntimeV2RoutingSelection {
  const automatic = isAutoRouteSentinel(provider) || isAutoRouteSentinel(model);
  // Same meaning as the ordinary send: MANUAL_MODEL pins a model, every other
  // mode lets routing choose. A request that says both is refused rather than
  // having one half silently dropped, which would run a different model than
  // the one the admission and the plan check were made for.
  if (requestedMode !== undefined && automatic === (requestedMode === RoutingMode.MANUAL_MODEL)) {
    throw new BusinessException(
      automatic
        ? 'routingMode MANUAL_MODEL needs a provider and model, not the AUTO sentinel'
        : `routingMode ${requestedMode} chooses the model itself; send the AUTO sentinel as provider and model`,
      RUNTIME_V2_ROUTING_MODE_CONFLICT_CODE,
      HttpStatus.BAD_REQUEST,
    );
  }
  if (automatic) {
    return { routingMode: requestedMode ?? RoutingMode.AUTO };
  }
  return {
    routingMode: RoutingMode.MANUAL_MODEL,
    provider,
    model,
    allowedModels: [`${provider}/${model}`],
  };
}
