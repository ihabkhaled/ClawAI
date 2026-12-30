import type { DeepResearchDisclosureCategory } from '@/enums/deep-research.enum';
import type { TranslateFunction } from '@/types/i18n.types';

/** The wire shapes of the privacy step and of the voice start. */
export type DeepResearchDisclosureText = {
  topic: string;
  questions: string[];
  focus: string | null;
};

export type DeepResearchDisclosureCheck = {
  findings: Array<{ category: DeepResearchDisclosureCategory; excerpt: string }>;
  revision: string;
  recipients: string[];
  /** False when a password or key was found: it can only be removed. */
  sendAsWrittenAllowed: boolean;
  redacted: DeepResearchDisclosureText;
};

export type DeepResearchDisclosureDecision = { revision: string; locale: string };

/** A recording read as text by the billed transcription route. */
export type DeepResearchTranscript = { text: string; truncated: boolean };

export type UseDeepResearchDisclosureReturn = {
  /** What was found, while the warning is open; else null. */
  check: DeepResearchDisclosureCheck | null;
  authorize: (locale: string) => void;
  /** False when the flagged words cannot be rewritten here; the Remove button is then left out. */
  canRemove?: boolean;
  /** Replaces the form text with the redacted one. Starts nothing. */
  remove: () => void;
  close: () => void;
};

export type DeepResearchDisclosureDialogProps = {
  t: TranslateFunction;
  locale: string;
  disclosure: UseDeepResearchDisclosureReturn;
};

export type UseDeepResearchVoiceReturn = {
  isSupported: boolean;
  warningOpen: boolean;
  isRecording: boolean;
  isTranscribing: boolean;
  /** The words were put in the question, to be read before starting. */
  added: boolean;
  errorKey: string | null;
  ask: () => void;
  confirm: () => void;
  dismiss: () => void;
  stop: () => void;
  discard: () => void;
};

export type UseDeepResearchWithdrawReturn = {
  open: boolean;
  setOpen: (open: boolean) => void;
  withdraw: () => void;
  isWithdrawing: boolean;
};

export type DeepResearchWithdrawConsentProps = { jobId: string };

export type DeepResearchVoiceStartProps = {
  t: TranslateFunction;
  onTranscript: (text: string) => void;
};

/** One save of an edited message; `consent` is the answer to the privacy warning. */
export type MessageEditRequest = { next: string; consent?: DeepResearchDisclosureDecision };
