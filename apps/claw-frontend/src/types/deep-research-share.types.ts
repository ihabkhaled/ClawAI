import type { DeepShareState } from '@/enums/deep-share-state.enum';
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

export type UseDeepResearchSharedReportReturn = {
  view: DeepSharePublicView | null;
  isLoading: boolean;
  isNotFound: boolean;
  isError: boolean;
};

export type UseDeepResearchShareOfferedReturn = { isOffered: boolean; isLive: boolean };

export type DeepResearchShareDialogProps = { t: TranslateFunction; jobId: string };
