import { type UserEntitlements } from '@claw/shared-entitlements';
import { type RoutingMode } from '../../../generated/prisma';

/**
 * How one Runtime V2 start should be routed. A manual selection carries the
 * pinned provider and model; an automatic selection carries neither, so the
 * routing engine is free to choose.
 */
export interface RuntimeV2RoutingSelection {
  readonly routingMode: RoutingMode;
  readonly provider?: string;
  readonly model?: string;
  readonly allowedModels?: string[];
}

/** The plan, as an AUTO run's `message.created` carries it to routing. */
export interface RuntimeV2AutoPlanFields extends CreditModelAccessFields {
  readonly allowedModels: string[];
  readonly modelAccessMode: UserEntitlements['modelAccessMode'];
  readonly allowedCostClasses: NonNullable<UserEntitlements['allowedCostClasses']>;
  readonly freeModelPriceCap: number | null;
}

/** What the plan refuses (credit, switched-off and not-primary rows) and bought credit opens (ADR-350), for routing. */
export interface CreditModelAccessFields {
  readonly deniedModels: string[];
  readonly creditUnlockedModels: string[];
}
