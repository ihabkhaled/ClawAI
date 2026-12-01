import { TranscriptionResponseIssue, TranscriptionUnusableReason } from '../../../common/enums';

/** The ledger and wire reason of a 200 that was not a transcript. */
export function unusableReasonOf(issue: TranscriptionResponseIssue): TranscriptionUnusableReason {
  switch (issue) {
    case TranscriptionResponseIssue.EMPTY:
      return TranscriptionUnusableReason.EMPTY;
    case TranscriptionResponseIssue.THOUGHT_ONLY:
      return TranscriptionUnusableReason.THOUGHT_ONLY;
    case TranscriptionResponseIssue.TRUNCATED:
      return TranscriptionUnusableReason.TRUNCATED;
    case TranscriptionResponseIssue.BLOCKED:
      return TranscriptionUnusableReason.BLOCKED;
    case TranscriptionResponseIssue.REFUSAL:
      return TranscriptionUnusableReason.REFUSAL;
  }
}
