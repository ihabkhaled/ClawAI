import type { DeepReportTranslationStatus } from '@/enums/deep-research-report.enum';
import type { Locale } from '@/enums/locale.enum';
import type { TranslateFunction } from '@/types/i18n.types';

export type DeepReportView = {
  /** The current version; 0 = the report as written. */
  revision: number;
  markdown: string;
  versions: Array<{ revision: number; createdAt: string }>;
  translationEnabled: boolean;
};

export type DeepReportVersion = { revision: number; markdown: string };

export type DeepReportTranslation = {
  locale: Locale;
  revision: number;
  status: DeepReportTranslationStatus;
  markdown: string | null;
};

export type UseDeepReportReturn = {
  /** The text on screen: the current or a chosen version, or its translation. Export sends exactly this. */
  content: string;
  revision: number;
  versions: number[];
  chosenVersion: number;
  /** Null = the original. */
  locale: Locale | null;
  canTranslate: boolean;
  isTranslating: boolean;
  isEditing: boolean;
  isSaving: boolean;
  draft: string;
  /** An i18n key, or null. */
  errorKey: string | null;
  chooseVersion: (revision: number) => void;
  /** A site language code; anything else is the original. */
  chooseLocale: (value: string) => void;
  startEdit: () => void;
  changeDraft: (draft: string) => void;
  cancelEdit: () => void;
  save: () => void;
};

export type DeepResearchReportPanelProps = {
  t: TranslateFunction;
  jobId: string;
  /** The report as written, shown until the versions have loaded. */
  written: string;
  /** False while the text is only the source list the server draws for a job with no report: it has no versions. */
  isWritten: boolean;
};

export type DeepResearchReportToolbarProps = {
  t: TranslateFunction;
  report: UseDeepReportReturn;
};
