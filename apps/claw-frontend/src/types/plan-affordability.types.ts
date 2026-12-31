import type { ModelPickerGroup } from './component.types';
import type { TranslateFunction } from './i18n.types';

export type HiddenPlanModel = {
  provider: string;
  model: string;
  costClass: string;
  affordableTokens: number | null;
};

export type PlanAffordability = {
  planId: string;
  name: string;
  slug: string;
  monthlyBudgetMicroUsd: number | null;
  isTopPlan: boolean;
  show: string[];
  hide: string[];
  hidden: HiddenPlanModel[];
};

export type AffordabilityRule = {
  tokens: number;
  inputShareBps: number;
  periodDays: number;
};

export type AffordabilityPreview = AffordabilityRule & {
  enabled: boolean;
  pricesAvailable: boolean;
  plans: PlanAffordability[];
};

export type AffordabilityOverrides = {
  show: string[];
  hide: string[];
};

export type AffordabilityRuleDraft = {
  tokens: string;
  inputShare: string;
  periodDays: string;
};

export type PlanAffordabilityCardProps = {
  plan: PlanAffordability;
  neededTokens: number;
  groups: ModelPickerGroup[];
  isLoadingModels: boolean;
  isSaving: boolean;
  onSave: (planId: string, overrides: AffordabilityOverrides) => void;
  locale: string;
  t: TranslateFunction;
};
