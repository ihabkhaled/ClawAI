import type {
  RegistrySettingAppliesAt,
  RegistrySettingChangeAction,
  RegistrySettingDanger,
  RegistrySettingDraftIssue,
  RegistrySettingFailure,
  RegistrySettingSource,
  RegistrySettingType,
} from '@/enums/registry-setting.enum';

/** Wire shapes of the generic settings API (ADR-295). Mirror of packages/shared-settings `setting-contract.types.ts`. */
export type RegistrySettingValue = number | string | boolean;
export type RegistrySettingBound = number | string;

export type RegistrySettingView = {
  key: string;
  /** Null only for an orphan row, which has no definition. */
  type: RegistrySettingType | null;
  value: RegistrySettingValue;
  default: RegistrySettingValue | null;
  min: RegistrySettingBound | null;
  max: RegistrySettingBound | null;
  step: RegistrySettingBound | null;
  options: string[] | null;
  unit: string;
  description: string;
  group: string;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
  isDefault: boolean;
  source: RegistrySettingSource;
  danger: RegistrySettingDanger;
  appliesAt: RegistrySettingAppliesAt;
  canEdit: boolean;
  orphan: boolean;
  modelRole?: string;
  /** A confidential value this viewer may not see: `value` is empty. */
  redacted?: boolean;
};

export type RegistrySettingListResponse = {
  scope: string;
  items: RegistrySettingView[];
};

export type RegistrySettingUpdateRequest = {
  value: RegistrySettingValue;
  reason?: string;
  expectedVersion: number;
};

export type RegistrySettingResetRequest = {
  reason?: string;
  expectedVersion?: number;
};

export type RegistrySettingHistoryEntry = {
  key: string;
  action: RegistrySettingChangeAction;
  version: number;
  oldValue: string | null;
  newValue: string | null;
  reason: string;
  actor: string;
  createdAt: string;
  /** The old and new values and the reason were removed for this viewer. */
  redacted?: boolean;
};

/** What a typed value became: the wire value, or the reason it cannot be sent. */
export type RegistrySettingDraftResult =
  | { ok: true; value: RegistrySettingValue }
  | { ok: false; issue: RegistrySettingDraftIssue; bound?: RegistrySettingBound };

export type RegistrySettingGroup = {
  name: string;
  items: RegistrySettingView[];
};

/** A refused save or reset, ready to show. `message` is the server's sentence (it names the bounds). */
export type RegistrySettingFailureInfo = {
  kind: RegistrySettingFailure;
  message: string;
};
