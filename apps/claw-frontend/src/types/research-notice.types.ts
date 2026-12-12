import type { ResearchNoticeRuleKind } from '@/enums/research-notice-rule.enum';

/** One stored text shape of research-service and the sentence it is shown as. */
export type ResearchNoticeRule = {
  pattern: RegExp;
  key: string;
  kind?: ResearchNoticeRuleKind;
};

/** What the reader sees: a fixed translated sentence, and data (an address, a host) shown left to right. */
export type ResearchNotice = {
  text: string;
  detail: string | null;
};

export type ResearchNoticeLineProps = {
  text: string | null;
  detail: string | null;
};

/** The research counts a route roadmap stores on a message. */
export type ResearchRoadmapSummary = {
  workflow?: string | null;
  toolsUsed?: string[];
  itemCount?: number;
  warningCount?: number;
};

/** What the runs page knows about a failed run: its stored text and the key the service named. */
export type ResearchRunErrorLineProps = {
  errorMessage: string | null;
  errorMessageKey?: string | null;
};
