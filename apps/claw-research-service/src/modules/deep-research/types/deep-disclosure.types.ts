import type { DeepDisclosureCategory } from '../enums/deep-disclosure-category.enum';

export type DeepDisclosurePattern = { category: DeepDisclosureCategory; pattern: RegExp };

/** One thing found. The excerpt is masked: it never repeats the value. */
export type DeepDisclosureFinding = { category: DeepDisclosureCategory; excerpt: string };

/** The text a person typed or spoke for one research. */
export type DeepDisclosureInput = {
  topic: string;
  questions: readonly string[];
  focus: string | null;
};

/** The person's decision, bound to the exact text by `revision`. */
export type DeepDisclosureDecision = { revision: string; locale: string };

/** `POST /research/deep/disclosure-check`: what the warning shows. Nothing is stored and nothing leaves. */
export type DeepDisclosureCheck = {
  findings: DeepDisclosureFinding[];
  revision: string;
  recipients: string[];
  sendAsWrittenAllowed: boolean;
  /** The same text with every found value removed. */
  redacted: DeepDisclosureInput;
};

export type DeepDisclosureRecordInput = {
  userId: string;
  jobId: string;
  inputHash: string;
  scope: string;
  recipientCategories: string[];
  categories: string[];
  purpose: string;
  disclosureVersion: string;
  locale: string;
  decision: string;
};

/** The job a consent is stored for. */
export type DeepDisclosureJobRef = { id: string; userId: string };
