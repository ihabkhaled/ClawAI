import type {
  DeepResearchAvailability,
  DeepResearchHubCheckId,
  DeepResearchHubCheckState,
  DeepResearchHubLinkId,
} from '@/enums/deep-research.enum';
import type { DeepResearchEligibility } from '@/types/deep-research.types';
import type { TranslateFunction } from '@/types/i18n.types';

/** What the side menu, the settings page and the jobs page need to know about Deep research for this person. */
export type DeepResearchEntry = {
  /** The feature is shown to this person (an admin still sees it while it is off). */
  offered: boolean;
  /** Old reports exist, so the menu keeps the entry even when nothing new can be started. */
  hasHistory?: boolean;
  /** The switch's state, for administrators only; null for everyone else. */
  availability: DeepResearchAvailability | null;
  eligibility: DeepResearchEligibility | null;
};

export type DeepResearchHubCheck = {
  id: DeepResearchHubCheckId;
  state: DeepResearchHubCheckState;
  text: string;
};

/** The facts the readiness list is made of; null while one is still loading or unreadable. */
export type DeepResearchHubFacts = {
  availability: DeepResearchAvailability | null;
  worker: { seenAt: string | null; alive: boolean } | null;
  keys: { stored: number; total: number } | null;
  models: { set: number; total: number } | null;
};

export type DeepResearchHubLink = {
  id: DeepResearchHubLinkId;
  href: string;
  title: string;
  /** The current state, or null while it loads or cannot be read. */
  value: string | null;
};

export type DeepResearchHubLinkInput = {
  t: TranslateFunction;
  locale: string;
  priceMicroUsd: number | null;
  researchSettings: { count: number; changed: number } | null;
  models: { set: number; total: number } | null;
  keys: { stored: number; total: number } | null;
};

export type UseDeepResearchPublicSwitchReturn = {
  /** Null while it loads or when it cannot be read. */
  isOn: boolean | null;
  canWrite: boolean;
  canRead: boolean;
  isError: boolean;
  isSaving: boolean;
  change: (next: boolean) => void;
};

export type UseDeepResearchHubReturn = {
  facts: DeepResearchHubFacts;
  priceMicroUsd: number | null;
  researchSettings: { count: number; changed: number } | null;
};

export type DeepResearchAdminPublicSwitchProps = {
  t: TranslateFunction;
  control: UseDeepResearchPublicSwitchReturn;
};

export type DeepResearchAdminNoticeProps = {
  t: TranslateFunction;
  availability: DeepResearchAvailability | null | undefined;
};

export type RegistrySettingsScopeNavProps = { scope: string; t: TranslateFunction };

export type DeepResearchAdminReadinessProps = {
  t: TranslateFunction;
  locale: string;
  facts: DeepResearchHubFacts;
};
