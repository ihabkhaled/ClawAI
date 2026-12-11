import type { WatchdogAiAnalysisStatus } from '@/enums/watchdog-ai-analysis-status.enum';
import type { WatchdogAiAssessment } from '@/enums/watchdog-ai-assessment.enum';
import type { WatchdogAiFailure } from '@/enums/watchdog-ai-failure.enum';
import type { WatchdogBlockStatus } from '@/enums/watchdog-block-status.enum';
import type { WatchdogBlockerState } from '@/enums/watchdog-blocker-state.enum';
import type { WatchdogEnforcement } from '@/enums/watchdog-enforcement.enum';
import type { WatchdogSkipReason } from '@/enums/watchdog-skip-reason.enum';

import type { TranslateFunction } from './i18n.types';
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
  costUsd: number;
  automatic: boolean;
  createdAt: string;
};

export type WatchdogAiSettings = {
  enabled: boolean;
  provider: string;
  model: string;
  dailyCapUsd: number;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
};

/** `GET /admin/watchdog/ai`. */
export type WatchdogAiOverview = {
  settings: WatchdogAiSettings;
  providers: string[];
  today: { spentUsd: number; calls: number; maxCalls: number };
  analyses: WatchdogAiAnalysis[];
};

export type WatchdogAlertAiData = { enabled: boolean; analysis: WatchdogAiAnalysis | null };

/** What the form holds while typing: numbers stay text until they are saved. */
export type WatchdogAiForm = {
  enabled: boolean;
  provider: string;
  model: string;
  dailyCapUsd: string;
  inputUsdPerMillion: string;
  outputUsdPerMillion: string;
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
  overview: WatchdogResponseQueryState & { data: WatchdogAiOverview | null };
};

export type WatchdogAutoBlockController = {
  overview: WatchdogResponseQueryState & { data: WatchdogAutoBlockOverview | null };
  setEnabled: (enabled: boolean) => void;
  isSaving: boolean;
};

export type WatchdogAlertAiController = WatchdogResponseQueryState & {
  data: WatchdogAlertAiData | null;
  analyse: () => void;
  isAnalysing: boolean;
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
  providers: string[];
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
