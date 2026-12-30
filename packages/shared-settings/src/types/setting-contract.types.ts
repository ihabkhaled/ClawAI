import type {
  SettingAppliesAt,
  SettingDanger,
  SettingType,
} from '../enums/setting-definition.enum';
import type { SettingErrorCode } from '../enums/setting-error-code.enum';
import type { SettingChangeAction, SettingSource } from '../enums/setting-state.enum';
import type { SettingWireBound, SettingWireValue } from './setting-definition.types';

/** What the caller may do; supplied by the service from the signed-in user. */
export type SettingViewerCapabilities = {
  /** The general right to edit settings; used for a key that names no `editPermission`. */
  canEdit: boolean;
  /** Permission names the caller holds; checked against a key's `editPermission`. */
  permissions?: readonly string[];
};

export type SettingActor = SettingViewerCapabilities & {
  /** User id written into `updatedBy` and the history. */
  id: string;
};

/** One setting as the admin API returns it. */
export type SettingView = {
  key: string;
  /** Null only for an orphan row, which has no definition. */
  type: SettingType | null;
  value: SettingWireValue;
  default: SettingWireValue | null;
  min: SettingWireBound | null;
  max: SettingWireBound | null;
  step: SettingWireBound | null;
  /** Allowed values for an `enum` setting. */
  options: string[] | null;
  unit: string;
  description: string;
  group: string;
  /** 0 when no row has been written yet. */
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
  isDefault: boolean;
  source: SettingSource;
  danger: SettingDanger;
  appliesAt: SettingAppliesAt;
  canEdit: boolean;
  /** A row exists with no definition behind it. */
  orphan: boolean;
  modelRole?: string;
  /** Present on a confidential key this viewer may not read: `value` is then empty. */
  redacted?: boolean;
};

export type SettingListResponse = {
  scope: string;
  items: SettingView[];
};

export type SettingUpdateRequest = {
  value: SettingWireValue;
  reason?: string;
  expectedVersion: number;
};

export type SettingResetRequest = {
  reason?: string;
  expectedVersion?: number;
};

/** A history row about to be written. */
export type SettingHistoryWrite = {
  key: string;
  action: SettingChangeAction;
  /** Version of the row after an update; the removed row's version on a reset. */
  version: number;
  oldValue: string | null;
  newValue: string | null;
  reason: string;
  actor: string;
};

export type SettingHistoryEntry = SettingHistoryWrite & {
  createdAt: string;
  /** Present when the values and the reason were removed for this viewer. */
  redacted?: boolean;
};

export type SettingErrorBody = {
  code: SettingErrorCode;
  message: string;
  min?: SettingWireBound | null;
  max?: SettingWireBound | null;
  /** Present on a version conflict: the version the row has now. */
  currentVersion?: number;
};
