import type { AbuseSettingGroup } from '@/enums/abuse-setting-group.enum';
import type { AbuseSettingKey } from '@/enums/abuse-setting-key.enum';
import type { AbuseSettingKind } from '@/enums/abuse-setting-kind.enum';
import type { TranslateFunction } from '@/types/i18n.types';

// ── The settings page (/admin/security/abuse) ───────────────────────────────────────────

/** How the page renders and validates one `security.abuse.*` setting. */
export type AbuseSettingField = {
  key: AbuseSettingKey;
  group: AbuseSettingGroup;
  kind: AbuseSettingKind;
  labelKey: string;
  helpKey: string | null;
  /** What auth-service uses while no row exists; the switch's default is the word `true`. */
  defaultValue: string;
  /** Inclusive bounds auth-service accepts; null for the switch. */
  min: number | null;
  max: number | null;
};

export type AbuseSettingGroupDefinition = {
  group: AbuseSettingGroup;
  titleKey: string;
  descriptionKey: string;
};

/** One card of the page: its copy and the fields it holds, in order. */
export type AbuseSettingGroupView = {
  definition: AbuseSettingGroupDefinition;
  fields: ReadonlyArray<AbuseSettingField>;
};

/** What the admin typed (or the switch word) by setting key. */
export type AbuseSettingValues = Record<AbuseSettingKey, string>;

/** An i18n key plus its parameters, for one invalid field. */
export type AbuseSettingError = {
  key: string;
  params?: Record<string, string | number>;
};

export type AbuseSettingErrors = Partial<Record<AbuseSettingKey, AbuseSettingError>>;

/** One PUT the save button sends. */
export type AbuseSettingChange = {
  key: AbuseSettingKey;
  value: string;
};

/** The outcome of saving several keys: which ones the server refused. */
export type AbuseSettingsSaveResult = {
  saved: AbuseSettingKey[];
  failed: AbuseSettingKey[];
};

export type UseAbuseSettingsFormReturn = {
  values: AbuseSettingValues;
  errors: AbuseSettingErrors;
  changes: AbuseSettingChange[];
  setValue: (key: AbuseSettingKey, value: string) => void;
  /** Validates; returns the PUTs to send, or null when a field is invalid. */
  validate: () => AbuseSettingChange[] | null;
};

export type UseSaveAbuseSettingsReturn = {
  save: (changes: AbuseSettingChange[]) => void;
  isSaving: boolean;
};

export type UseAdminAbuseSettingsPageReturn = {
  t: TranslateFunction;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
  canEdit: boolean;
  groups: ReadonlyArray<AbuseSettingGroupView>;
  values: AbuseSettingValues;
  errors: AbuseSettingErrors;
  hasChanges: boolean;
  isSaving: boolean;
  setValue: (key: AbuseSettingKey, value: string) => void;
  save: () => void;
};

export type AbuseSettingsGroupCardProps = {
  group: AbuseSettingGroupView;
  values: AbuseSettingValues;
  errors: AbuseSettingErrors;
  disabled: boolean;
  onChange: (key: AbuseSettingKey, value: string) => void;
  t: TranslateFunction;
};

export type AbuseSettingInputProps = {
  field: AbuseSettingField;
  value: string;
  error: AbuseSettingError | undefined;
  disabled: boolean;
  onChange: (key: AbuseSettingKey, value: string) => void;
  t: TranslateFunction;
};

export type AbuseKillSwitchProps = {
  field: AbuseSettingField;
  value: string;
  disabled: boolean;
  onChange: (key: AbuseSettingKey, value: string) => void;
  t: TranslateFunction;
};

// ── One user's abuse history (GET /admin/users/:userId/abuse) ───────────────────────────

/** Counts per signal code at the moment of a suspension. Counts only, never a value. */
export type UserAbuseEvidence = Record<string, number>;

export type UserAbuseSuspension = {
  id: string;
  /** The rung of the ladder: 1, 2 or 3. */
  level: number;
  reasonCode: string;
  evidence: UserAbuseEvidence;
  startedAt: string;
  endsAt: string;
  liftedAt: string | null;
  liftedByUserId: string | null;
  /** Not lifted and not yet ended. */
  active: boolean;
};

/** One stored per-minute bucket of a signal. */
export type UserAbuseSignal = {
  code: string;
  /** Which service or route raised it, for example `auth.http`. */
  source: string;
  /** The window count at the moment the bucket was stored. */
  count: number;
  /** True when this code can suspend the account; false is evidence only. */
  counted: boolean;
  bucketStart: string;
};

export type UserAbuseView = {
  autoSuspendEnabled: boolean;
  suspensions: UserAbuseSuspension[];
  signals: UserAbuseSignal[];
  /** Times this account signed in on a device a banned account used. */
  bannedDeviceSignins: number;
  /** Times a refresh token of this account was replayed. */
  tokenReuseEvents: number;
};

export type UseAdminUserAbuseReturn = {
  view: UserAbuseView | undefined;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

export type UserAbusePanelProps = {
  userId: string;
  locale: string;
  t: TranslateFunction;
};

export type AbuseSwitchedOffNoteProps = {
  autoSuspendEnabled: boolean;
  t: TranslateFunction;
};

export type AbuseSuspensionRowProps = {
  suspension: UserAbuseSuspension;
  locale: string;
  t: TranslateFunction;
};

export type AbuseSignalRowProps = {
  signal: UserAbuseSignal;
  locale: string;
  t: TranslateFunction;
};
