import type { TranslateFunction } from './i18n.types';
import type { WatchdogResponseQueryState } from './watchdog-response.types';

/** `GET /admin/watchdog/row-flagging`. */
export type WatchdogRowFlagging = {
  enabled: boolean;
  /** Null until an admin saves the switch: the server default applies. */
  updatedAt: string | null;
  updatedByUserId: string | null;
};

export type WatchdogRowFlaggingController = {
  state: WatchdogResponseQueryState & { data: WatchdogRowFlagging | null };
  setEnabled: (enabled: boolean) => void;
  isSaving: boolean;
  canManage: boolean;
};

export type WatchdogRowFlaggingCardProps = WatchdogRowFlaggingController & {
  t: TranslateFunction;
};

/** `adminWatchdog.rowFlagging.*`. */
export type WatchdogRowFlaggingTranslation = {
  switchLabel: string;
  description: string;
  loading: string;
  loadFailed: string;
  saved: string;
  saveFailed: string;
};
