import type { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';

import type { TranslateFunction } from './i18n.types';

/** A named filter set kept in this browser. `query` is the table's part of the page URL. */
export type WatchdogSavedFilter = { name: string; query: string };

export type WatchdogSavedFiltersController = {
  items: readonly WatchdogSavedFilter[];
  name: string;
  setName: (name: string) => void;
  canSave: boolean;
  isFull: boolean;
  /** The browser refused to store the last change (private mode, quota). */
  hasStorageError: boolean;
  save: () => void;
  apply: (name: string) => void;
  remove: (name: string) => void;
};

export type WatchdogSavedFiltersProps = { kind: WatchdogTableKind; t: TranslateFunction };
