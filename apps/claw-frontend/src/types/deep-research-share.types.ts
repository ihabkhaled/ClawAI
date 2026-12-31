import type { DeepShareState } from '@/enums/deep-share-state.enum';
import type { Locale } from '@/enums/locale.enum';
import type { TranslateFunction } from '@/types/i18n.types';

export type DeepShareStatus = {
  available: boolean;
  active: boolean;
  createdAt: string | null;
  expiresAt: string | null;
};

export type DeepShareCreated = DeepShareStatus & { token: string };

/** What research-service sends an anonymous reader. */
export type DeepSharePublicView = {
  state: DeepShareState;
  reportMarkdown: string | null;
  pagesRead: number;
  sourcesFound: number;
  sources: { url: string; host: string; title: string | null; citationIndex: number | null }[];
  expiresAt: string | null;
  edited: boolean;
  /** Which saved version this is. */
  revision: number;
  translationEnabled: boolean;
};

export type UseDeepResearchShareReturn = {
  status: DeepShareStatus | null;
  url: string | null;
  lifetime: string;
  setLifetime: (value: string) => void;
  create: () => void;
  stop: () => void;
  copy: () => void;
  isCopied: boolean;
  isPending: boolean;
  isError: boolean;
};

export type UseSharedReportTranslationReturn = {
  /** The translation when one is ready, else the report as sent. */
  content: string;
  /** Null = the original. */
  locale: Locale | null;
  /** Switched on, and there is a finished report to translate. */
  isOffered: boolean;
  /** A signed-in reader may choose a language. */
  canChoose: boolean;
  isTranslating: boolean;
  isTranslated: boolean;
  /** An i18n key, or null. */
  errorKey: string | null;
  /** A site language code; anything else is the original. */
  chooseLocale: (value: string) => void;
};

export type DeepResearchSharedReportBodyProps = {
  t: TranslateFunction;
  token: string;
  view: DeepSharePublicView;
};

export type UseDeepResearchSharedReportReturn = {
  token: string;
  view: DeepSharePublicView | null;
  isLoading: boolean;
  isNotFound: boolean;
  isError: boolean;
};

export type UseDeepResearchShareOfferedReturn = { isOffered: boolean; isLive: boolean };

export type DeepResearchShareDialogProps = { t: TranslateFunction; jobId: string };
