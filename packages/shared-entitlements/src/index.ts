export {
  EntitlementsAdapter,
  EntitlementsRequestError,
  type EntitlementsAdapterOptions,
  type QuotaReserveResult,
  type QuotaFinalizeInput,
  type FeatureReleaseReason,
  type FeatureReservation,
  type FeatureReservationInput,
  type FeatureSettlementDetails,
  type FeatureSettlementOutcome,
  type FeatureUsageInput,
  type ReservedFeature,
  type ResearchUsageFeature,
} from './entitlements-adapter';
export { fileReservationKey, keepFeatureLease, runWithFileAllowance } from './file-allowance';
export {
  FILE_TRY_END_CODES,
  fileTryChargeId,
  fileTryChargePrefix,
  fileTryEndVerdict,
  isFileTryChargeId,
  parseFileHoldKey,
  parseFileTryRefund,
  type FileTryEndCode,
  type FileTryRefund,
  type FileTryTurn,
} from './file-try';
export type {
  FeatureLease,
  FileAllowanceRunInput,
  FileAllowanceRunResult,
  FileReservationKeyParts,
} from './file-allowance.types';
export { CREDIT_UNLOCKABLE_FEATURES } from './credit-unlockable-features.constants';
export { describeEntitlementsFailure } from './describe-failure';
export { findTrialRefusal } from './trial-refusal';
export {
  allowedModelKeys,
  hasPermission,
  hasPlanFeature,
  isCostClassOpen,
  isModelUnlockedByCredit,
  isModelAllowedForUsage,
  isModelHiddenByPlan,
  isModelRefusedByPlanRow,
  planModelKey,
  planRefusedRows,
  resolveEntitlementFeatureAccess,
  resolvePlanLimit,
} from './helpers';
export {
  ModelUsageType,
  type AllowedModel,
  type BoughtCreditOptions,
  type PlanFeature,
  type PlanFeatureGates,
  type QuotaWindowUsage,
  type UserEntitlements,
} from './types';
export { PermissionGuard } from './permission.guard';
export { RequirePermissions } from './require-permissions.decorator';
export {
  EntitlementsModule,
  type EntitlementsModuleAsyncOptions,
  type EntitlementsModuleOptions,
} from './entitlements.module';
export { ENTITLEMENTS_ADAPTER, REQUIRE_PERMISSIONS_KEY } from './entitlements.tokens';
export {
  ModelAuthorizationDenial,
  authorizeModel,
  type ModelAuthorizationFacts,
  type ModelAuthorizationResult,
} from './model-authorization';
export { PaygMeter } from './payg-meter';
export {
  PaygCreditExhaustedError,
  isPaygCreditExhaustedError,
} from './payg-credit-exhausted.error';
export type {
  PaygFinalizeCalls,
  PaygFinalizeUsage,
  PaygHold,
  PaygMeterOptions,
  PaygReleaseReason,
  PaygReserveInput,
  PaygUnmeteredReason,
} from './payg-meter.types';
export type { EntitlementsLookupOptions } from './entitlements-lookup.types';
export { PaygMeterHttpError } from './payg-meter-http.error';
export type {
  PaygFinalizeRetryOptions,
  PaygRetrySetting,
  PaygFinalizeStore,
  PaygPendingFinalize,
} from './payg-finalize-retry.types';
export type { PaygMediaQuote, PaygMediaQuoteItem } from './payg-meter.types';
export type {
  PaygMayStartInput,
  PaygMayStartRefusal,
  PaygMayStartResult,
  PaygPlatformCostInput,
  PaygPlatformCostRefusal,
  PaygPlatformCostResult,
} from './payg-meter.types';
export {
  paygFinalizeStoreOver,
  pendingFinalizeFromRow,
  type PaygFinalizeRow,
  type PaygFinalizeRowAccess,
} from './payg-finalize-row';
