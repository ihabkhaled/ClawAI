import { DeepResearchJobSize } from '@claw/shared-types';
import { useCallback, useEffect, useState } from 'react';

import {
  PLAN_FORM_DEFAULTS,
  PLAN_FORM_ERROR_ALIASES,
  PLAN_TRIAL_DURATION_DAYS,
} from '@/constants/plan.constants';
import { createPlanSchema, updatePlanSchema } from '@/lib/validation/plan.schema';
import type {
  CreatePlanRequest,
  PlanFormFieldErrors,
  PlanFormState,
  PlanView,
  UpdatePlanRequest,
  UsePlanFormResult,
} from '@/types';
import { microUsdToUsdInput } from '@/utilities/micro-usd-input.utility';
import { clearedPlanLimits } from '@/utilities/plan-cleared-limits.utility';
import { fileCapToInput, resetFileCaps } from '@/utilities/plan-file-cap.utility';
import { bpsToPercentText, percentTextToBps } from '@/utilities/plan-share.utility';

const numToStr = (value: number | null): string => (value === null ? '' : String(value));

const fromPlan = (plan: PlanView): PlanFormState => ({
  name: plan.name,
  slug: plan.slug,
  description: plan.description ?? '',
  displayOrder: String(plan.displayOrder),
  isPublic: plan.isPublic,
  isTrial: plan.isTrial,
  trialDurationDays: String(plan.trialDurationDays ?? PLAN_TRIAL_DURATION_DAYS),
  dailyTokenQuota: String(plan.dailyTokenQuota),
  weeklyTokenQuota: numToStr(plan.weeklyTokenQuota),
  monthlyTokenQuota: numToStr(plan.monthlyTokenQuota),
  monthlyProviderCostCeilingMicroUsd: numToStr(plan.monthlyProviderCostCeilingMicroUsd),
  creditSharePercent: bpsToPercentText(plan.paygCreditPercentBps),
  costLimitSharePercent:
    plan.costLimitPercentBps === undefined ? null : bpsToPercentText(plan.costLimitPercentBps),
  maxChatsPerDay: numToStr(plan.maxChatsPerDay),
  maxMessagesPerDay: numToStr(plan.maxMessagesPerDay),
  maxWorkspaceConnections: numToStr(plan.maxWorkspaceConnections),
  maxContextPacks: numToStr(plan.maxContextPacks),
  maxMemoryItems: numToStr(plan.maxMemoryItems),
  maxVideoSeconds: numToStr(plan.maxVideoSeconds),
  maxInstalledPlugins: numToStr(plan.maxInstalledPlugins),
  maxUserMcpServers: numToStr(plan.maxUserMcpServers),
  maxPluginCallsPerDay: numToStr(plan.maxPluginCallsPerDay ?? null),
  maxFileGenerationsPerDay: fileCapToInput(plan.maxFileGenerationsPerDay),
  maxFileTransformsPerDay: fileCapToInput(plan.maxFileTransformsPerDay),
  featureAccess: plan.featureAccess ?? PLAN_FORM_DEFAULTS.featureAccess,
  maxThreadGenerationsPerMonth: numToStr(plan.maxThreadGenerationsPerMonth ?? null),
  maxThreadGenerationsLifetime: numToStr(plan.maxThreadGenerationsLifetime ?? null),
  // An older auth-service sends neither: the form then shows the safe default, 0 jobs and STANDARD.
  deepResearchJobsPerMonth:
    plan.deepResearchJobsPerMonth === undefined ? '0' : numToStr(plan.deepResearchJobsPerMonth),
  deepResearchMaxCostPerJob: microUsdToUsdInput(plan.deepResearchMaxCostMicroUsdPerJob),
  deepResearchStartAllowed: plan.deepResearchStartAllowed ?? null,
  deepResearchRetentionDays: numToStr(plan.deepResearchRetentionDays ?? null),
  deepResearchJobSize: plan.deepResearchJobSize ?? DeepResearchJobSize.STANDARD,
  deepResearchOveragePriceUsd: microUsdToUsdInput(plan.deepResearchOveragePriceMicroUsd),
  creditConnectorFreeRequestsPerMonth: numToStr(plan.creditConnectorFreeRequestsPerMonth ?? null),
  creditConnectorFreeBudgetUsd: microUsdToUsdInput(plan.creditConnectorFreeBudgetMicroUsd),
  creditConnectorFreeMaxModelOutputUsd: microUsdToUsdInput(
    plan.creditConnectorFreeMaxModelOutputMicroUsd,
  ),
  maxInputTokensPerCall: numToStr(plan.maxInputTokensPerCall ?? null),
  maxOutputTokensPerCall: numToStr(plan.maxOutputTokensPerCall ?? null),
  maxCostPerCallUsd: microUsdToUsdInput(plan.maxCostPerCallMicroUsd),
  allowCompareMode: plan.allowCompareMode,
  allowJudgeMode: plan.allowJudgeMode,
  allowResearchMode: plan.allowResearchMode,
  allowCriticReview: plan.allowCriticReview,
  allowWorkspaces: plan.allowWorkspaces,
  allowMemory: plan.allowMemory,
  allowContextPacks: plan.allowContextPacks,
  allowConsensusMode: plan.allowConsensusMode,
  allowEscalationChain: plan.allowEscalationChain,
  allowRepairLab: plan.allowRepairLab,
  allowTaskDecomposer: plan.allowTaskDecomposer,
  allowBestOfN: plan.allowBestOfN,
  allowVerifier: plan.allowVerifier,
  allowPipelineLab: plan.allowPipelineLab,
  allowCostEnsemble: plan.allowCostEnsemble,
  allowRolePack: plan.allowRolePack,
  allowImageGeneration: plan.allowImageGeneration,
  allowHelperVision: plan.allowHelperVision,
  allowTextToSpeech: plan.allowTextToSpeech,
  allowPlugins: plan.allowPlugins,
});

const buildPayload = (state: PlanFormState): Record<string, unknown> => ({
  name: state.name,
  slug: state.slug,
  description: state.description.length === 0 ? undefined : state.description,
  displayOrder: state.displayOrder,
  isPublic: state.isPublic,
  isTrial: state.isTrial,
  trialDurationDays: state.isTrial ? state.trialDurationDays : null,
  dailyTokenQuota: state.dailyTokenQuota,
  weeklyTokenQuota: state.weeklyTokenQuota,
  monthlyTokenQuota: state.monthlyTokenQuota,
  monthlyProviderCostCeilingMicroUsd: state.monthlyProviderCostCeilingMicroUsd,
  paygCreditPercentBps: percentTextToBps(state.creditSharePercent),
  ...(state.costLimitSharePercent === null
    ? {}
    : { costLimitPercentBps: percentTextToBps(state.costLimitSharePercent) }),
  maxChatsPerDay: state.maxChatsPerDay,
  maxMessagesPerDay: state.maxMessagesPerDay,
  maxWorkspaceConnections: state.maxWorkspaceConnections,
  maxContextPacks: state.maxContextPacks,
  maxMemoryItems: state.maxMemoryItems,
  maxVideoSeconds: state.maxVideoSeconds,
  maxInstalledPlugins: state.maxInstalledPlugins,
  maxUserMcpServers: state.maxUserMcpServers,
  maxPluginCallsPerDay: state.maxPluginCallsPerDay,
  maxFileGenerationsPerDay: state.maxFileGenerationsPerDay,
  maxFileTransformsPerDay: state.maxFileTransformsPerDay,
  featureAccess: state.featureAccess,
  maxThreadGenerationsPerMonth: state.maxThreadGenerationsPerMonth,
  maxThreadGenerationsLifetime: state.maxThreadGenerationsLifetime,
  deepResearchJobsPerMonth: state.deepResearchJobsPerMonth,
  // Typed in dollars; the schema turns it into integer micro-USD under the API's own name.
  deepResearchMaxCostMicroUsdPerJob: state.deepResearchMaxCostPerJob,
  deepResearchStartAllowed: state.deepResearchStartAllowed,
  deepResearchRetentionDays: state.deepResearchRetentionDays,
  deepResearchJobSize: state.deepResearchJobSize,
  // Typed in dollars; the schema turns it into integer micro-USD. Blank sends null: back to the global price.
  deepResearchOveragePriceMicroUsd: state.deepResearchOveragePriceUsd,
  creditConnectorFreeRequestsPerMonth: state.creditConnectorFreeRequestsPerMonth,
  // Typed in dollars; the schema turns them into integer micro-USD under the API's own names.
  creditConnectorFreeBudgetMicroUsd: state.creditConnectorFreeBudgetUsd,
  creditConnectorFreeMaxModelOutputMicroUsd: state.creditConnectorFreeMaxModelOutputUsd,
  maxInputTokensPerCall: state.maxInputTokensPerCall,
  maxOutputTokensPerCall: state.maxOutputTokensPerCall,
  maxCostPerCallMicroUsd: state.maxCostPerCallUsd,
  allowCompareMode: state.allowCompareMode,
  allowJudgeMode: state.allowJudgeMode,
  allowResearchMode: state.allowResearchMode,
  allowCriticReview: state.allowCriticReview,
  allowWorkspaces: state.allowWorkspaces,
  allowMemory: state.allowMemory,
  allowContextPacks: state.allowContextPacks,
  allowConsensusMode: state.allowConsensusMode,
  allowEscalationChain: state.allowEscalationChain,
  allowRepairLab: state.allowRepairLab,
  allowTaskDecomposer: state.allowTaskDecomposer,
  allowBestOfN: state.allowBestOfN,
  allowVerifier: state.allowVerifier,
  allowPipelineLab: state.allowPipelineLab,
  allowCostEnsemble: state.allowCostEnsemble,
  allowRolePack: state.allowRolePack,
  allowImageGeneration: state.allowImageGeneration,
  allowHelperVision: state.allowHelperVision,
  allowTextToSpeech: state.allowTextToSpeech,
  allowPlugins: state.allowPlugins,
});

export function usePlanForm(initial: PlanView | null): UsePlanFormResult {
  const [state, setState] = useState<PlanFormState>(() =>
    initial ? fromPlan(initial) : PLAN_FORM_DEFAULTS,
  );
  const [fieldErrors, setFieldErrors] = useState<PlanFormFieldErrors>({});

  useEffect(() => {
    setState(initial ? fromPlan(initial) : PLAN_FORM_DEFAULTS);
    setFieldErrors({});
  }, [initial]);

  const setField = useCallback(
    <K extends keyof PlanFormState>(field: K, value: PlanFormState[K]): void => {
      setState((prev) => ({ ...prev, [field]: value }));
      setFieldErrors((prev) => {
        const alias = PLAN_FORM_ERROR_ALIASES[field] as keyof PlanFormFieldErrors | undefined;
        if (prev[field] === undefined && (alias === undefined || prev[alias] === undefined)) {
          return prev;
        }
        const next = { ...prev };
        delete next[field];
        if (alias !== undefined) {
          delete next[alias];
        }
        return next;
      });
    },
    [],
  );

  const collectErrors = useCallback((issues: { path: PropertyKey[]; message: string }[]): void => {
    const errors: PlanFormFieldErrors = {};
    for (const issue of issues) {
      const key = issue.path[0] as keyof PlanFormFieldErrors;
      if (errors[key] === undefined) {
        errors[key] = issue.message;
      }
    }
    setFieldErrors(errors);
  }, []);

  const buildCreateRequest = useCallback((): CreatePlanRequest | null => {
    const result = createPlanSchema.safeParse(buildPayload(state));
    if (result.success) {
      return result.data as CreatePlanRequest;
    }
    collectErrors(result.error.issues);
    return null;
  }, [state, collectErrors]);

  const buildUpdateRequest = useCallback((): UpdatePlanRequest | null => {
    const result = updatePlanSchema.safeParse(buildPayload(state));
    if (result.success) {
      return {
        ...result.data,
        ...resetFileCaps(initial, state),
        ...clearedPlanLimits(initial, state),
      } as UpdatePlanRequest;
    }
    collectErrors(result.error.issues);
    return null;
  }, [initial, state, collectErrors]);

  return { state, setField, fieldErrors, buildCreateRequest, buildUpdateRequest };
}
