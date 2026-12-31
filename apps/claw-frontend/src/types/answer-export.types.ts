import type { AnswerExportFormat } from '@/enums/answer-export-format.enum';
import type { MessageCitation } from '@/types/chat.types';
import type { TranslateFunction } from '@/types/i18n.types';

export type AnswerExportOption = {
  format: AnswerExportFormat;
  extension: string;
  labelKey: string;
  /** Built in the browser rather than converted by the server. */
  inBrowser: boolean;
};

export type UseAnswerExportResult = {
  exportAs: (option: AnswerExportOption) => void;
  pendingFormat: AnswerExportFormat | null;
  failed: boolean;
};

export type AnswerExportMenuProps = {
  content: string;
  t: TranslateFunction;
};

export type AnswerExpandDialogProps = {
  content: string;
  /** The sources the answer's `[n]` marks link to. */
  citations?: readonly MessageCitation[];
  t: TranslateFunction;
};

/** Markdown with its code taken out, and the way to put it back. */
export type ShieldedMarkdown = {
  text: string;
  restore: (text: string) => string;
};
