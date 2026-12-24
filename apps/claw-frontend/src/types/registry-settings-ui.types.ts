import type { ModelPickerGroup } from '@/types/component.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  RegistrySettingFailureInfo,
  RegistrySettingGroup,
  RegistrySettingHistoryEntry,
  RegistrySettingResetRequest,
  RegistrySettingUpdateRequest,
  RegistrySettingValue,
  RegistrySettingView,
} from '@/types/registry-settings.types';

export type UseRegistrySettingsReturn = {
  items: RegistrySettingView[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

export type UseRegistrySettingHistoryReturn = {
  t: TranslateFunction;
  locale: string;
  entries: RegistrySettingHistoryEntry[];
  isLoading: boolean;
  isError: boolean;
};

/** A save or a reset in flight, and the sentence for why the server refused it. */
export type UseRegistrySettingWriteReturn<TBody> = {
  write: (key: string, body: TBody) => void;
  isWriting: boolean;
  failure: RegistrySettingFailureInfo | null;
  clearFailure: () => void;
};

export type UseRegistrySettingUpdateReturn =
  UseRegistrySettingWriteReturn<RegistrySettingUpdateRequest>;
export type UseRegistrySettingResetReturn =
  UseRegistrySettingWriteReturn<RegistrySettingResetRequest>;

export type UseRegistrySettingDraftReturn = {
  draft: string;
  setDraft: (draft: string) => void;
  reason: string;
  setReason: (reason: string) => void;
  /** The first thing wrong with the draft or the reason, in words; null when there is nothing. */
  error: string | null;
  /** The value to send, or null (and the error set) when the draft or the reason cannot be sent. */
  validate: () => RegistrySettingValue | null;
};

export type UseRegistrySettingEditFormReturn = UseRegistrySettingDraftReturn & {
  t: TranslateFunction;
  isSaving: boolean;
  failure: RegistrySettingFailureInfo | null;
  isConfirming: boolean;
  setConfirming: (open: boolean) => void;
  submit: () => void;
  confirm: () => void;
  reload: () => void;
};

export type UseRegistrySettingResetFormReturn = {
  t: TranslateFunction;
  reason: string;
  setReason: (reason: string) => void;
  error: string | null;
  isResetting: boolean;
  failure: RegistrySettingFailureInfo | null;
  submit: () => void;
  reload: () => void;
};

export type UseRegistryModelFieldReturn = {
  t: TranslateFunction;
  groups: ModelPickerGroup[];
  value: string | null;
  isLoading: boolean;
  onChange: (pickerValue: string | null) => void;
};

export type UseRegistrySettingsPageReturn = {
  t: TranslateFunction;
  scope: string;
  /** The area's name in the viewer's language. */
  scopeLabel: string;
  isScopeValid: boolean;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
  groups: RegistrySettingGroup[];
  canManage: boolean;
  editing: RegistrySettingView | null;
  resetting: RegistrySettingView | null;
  history: RegistrySettingView | null;
  openEdit: (setting: RegistrySettingView) => void;
  openReset: (setting: RegistrySettingView) => void;
  openHistory: (setting: RegistrySettingView) => void;
  closeDialogs: () => void;
};

export type RegistrySettingRowProps = {
  setting: RegistrySettingView;
  canManage: boolean;
  t: TranslateFunction;
  onEdit: (setting: RegistrySettingView) => void;
  onReset: (setting: RegistrySettingView) => void;
  onHistory: (setting: RegistrySettingView) => void;
};

export type RegistrySettingGroupCardProps = Omit<RegistrySettingRowProps, 'setting'> & {
  group: RegistrySettingGroup;
};

export type RegistrySettingDialogProps = {
  scope: string;
  setting: RegistrySettingView;
  onClose: () => void;
};

export type RegistrySettingValueFieldProps = {
  id: string;
  setting: RegistrySettingView;
  draft: string;
  onChange: (draft: string) => void;
  disabled: boolean;
  invalid: boolean;
  t: TranslateFunction;
};

export type RegistrySettingModelFieldProps = {
  id: string;
  value: string;
  onChange: (modelId: string) => void;
  disabled: boolean;
};

export type RegistrySettingFailureAlertProps = {
  failure: RegistrySettingFailureInfo;
  onReload: () => void;
  t: TranslateFunction;
};

export type RegistrySettingHistorySheetProps = {
  scope: string;
  setting: RegistrySettingView;
  onClose: () => void;
};

export type RegistrySettingBadgesProps = {
  setting: RegistrySettingView;
  t: TranslateFunction;
};

export type RegistrySettingFactsProps = {
  setting: RegistrySettingView;
  t: TranslateFunction;
};
