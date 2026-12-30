import type { WatchdogAiAnalysisStatus } from '@/enums/watchdog-ai-analysis-status.enum';
import type { WatchdogAiAssessment } from '@/enums/watchdog-ai-assessment.enum';
import type { WatchdogAiFailure } from '@/enums/watchdog-ai-failure.enum';
import type { WatchdogBlockStatus } from '@/enums/watchdog-block-status.enum';
import type { WatchdogBlockerState } from '@/enums/watchdog-blocker-state.enum';
import type { WatchdogEnforcement } from '@/enums/watchdog-enforcement.enum';
import type { WatchdogSkipReason } from '@/enums/watchdog-skip-reason.enum';

import type { ModelPickerGroup } from './component.types';
import type { TranslateFunction } from './i18n.types';
import type { PlatformModelChainRowView } from './platform-model.types';
import type { WatchdogLoadError } from './security-watchdog.types';

export type WatchdogBlock = {
  id: string;
  address: string;
  status: WatchdogBlockStatus;
  kind: string;
  reason: string;
  requests: number;
  createdAt: string;
  expiresAt: string | null;
  endedAt: string | null;
  endedByUserId: string | null;
  skipReason: WatchdogSkipReason | null;
  enforcement: WatchdogEnforcement | null;
  /** Active, or ended while its accounts are still blocked. */
  canUnblock: boolean;
  /** Accounts and devices stay blocked longer than the address. Null when none are. */
  accountsBlockedUntil: string | null;
};

/** `GET /admin/watchdog/response`. */
export type WatchdogAutoBlockOverview = {
  enabled: boolean;
  updatedAt: string | null;
  updatedByUserId: string | null;
  activeCount: number;
  blockedLastHour: number;
  limits: {
    blockHours: number;
    maxActive: number;
    maxPerHour: number;
    adminProtectionDays: number;
  };
  blocker: { state: WatchdogBlockerState; checkedAt: string | null };
  adminAddressesKnown: boolean;
  listWriteFailing: boolean;
};

export type WatchdogBlockLists = { active: WatchdogBlock[]; history: WatchdogBlock[] };

export type WatchdogAiAnalysis = {
  alertId: string;
  status: WatchdogAiAnalysisStatus;
  verdict: {
    assessment: WatchdogAiAssessment;
    confidence: number;
    explanation: string;
    suggestedSteps: string[];
  } | null;
  failure: WatchdogAiFailure | null;
  model: string;
  automatic: boolean;
  createdAt: string;
};

/** What the admin chooses: the form, and the body of the save. */
export type WatchdogAiForm = {
  enabled: boolean;
  provider: string;
  model: string;
};

export type WatchdogAiSettings = WatchdogAiForm & {
  updatedAt: string | null;
  updatedByUserId: string | null;
};

/** `GET /admin/watchdog/ai`, and the answer to saving the settings. */
export type WatchdogAiOverview = {
  settings: WatchdogAiSettings;
  providers: string[];
  limits: { callsLastHour: number; maxCallsPerHour: number; maxCallsPerMinute: number };
  analyses: WatchdogAiAnalysis[];
};

export type WatchdogAlertAiData = { enabled: boolean; analysis: WatchdogAiAnalysis | null };

/** The model picker of the AI settings: what it offers and how the chosen model shows. */
export type WatchdogAiModelPicker = {
  groups: ModelPickerGroup[];
  row: PlatformModelChainRowView;
  isLoading: boolean;
  /** False while loading or when no allowed provider is listed: nothing is "unavailable" then. */
  isKnown: boolean;
};

export type WatchdogResponseQueryState = {
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
};

export type WatchdogBlocksPageController = WatchdogAutoBlockController & {
  t: TranslateFunction;
  canManage: boolean;
  lists: WatchdogResponseQueryState & { data: WatchdogBlockLists };
  unblock: {
    pending: WatchdogBlock | null;
    isRunning: boolean;
    ask: (block: WatchdogBlock) => void;
    cancel: () => void;
    confirm: () => void;
  };
};

export type WatchdogAiSettingsFormController = {
  form: WatchdogAiForm | null;
  change: (patch: Partial<WatchdogAiForm>) => void;
  isValid: boolean;
  save: () => void;
  isSaving: boolean;
};

export type WatchdogAiPageController = WatchdogAiSettingsFormController & {
  t: TranslateFunction;
  canManage: boolean;
  modelPicker: WatchdogAiModelPicker;
  overview: WatchdogResponseQueryState & { data: WatchdogAiOverview | null };
};

export type WatchdogAutoBlockController = {
  overview: WatchdogResponseQueryState & { data: WatchdogAutoBlockOverview | null };
  setEnabled: (enabled: boolean) => void;
  isSaving: boolean;
};

export type WatchdogAlertAiController = WatchdogResponseQueryState & {
  data: WatchdogAlertAiData | null;
};

export type WatchdogBlockStatusProps = {
  overview: WatchdogAutoBlockOverview;
  onToggle: (enabled: boolean) => void;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogBlockRowProps = {
  block: WatchdogBlock;
  onUnblock: (block: WatchdogBlock) => void;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogAiSettingsFormProps = {
  form: WatchdogAiForm;
  modelPicker: WatchdogAiModelPicker;
  onChange: (patch: Partial<WatchdogAiForm>) => void;
  onSave: () => void;
  isValid: boolean;
  isSaving: boolean;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogAiAnalysisCardProps = {
  analysis: WatchdogAiAnalysis;
  t: TranslateFunction;
};

export type WatchdogAlertAiProps = { alertId: string; t: TranslateFunction };
