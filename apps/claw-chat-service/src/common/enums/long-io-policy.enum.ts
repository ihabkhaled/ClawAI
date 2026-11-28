/**
 * How one model call of a chat surface takes part in "read it all, write it all" (ADR-231, amended 2026-11-28).
 *
 * The call site decides, because only it knows whether the call answers from the attached files or only grades,
 * classifies or rewrites something else. An unclassified call is NONE, so it behaves exactly as it did before.
 */
export enum LongIoPolicy {
  /** The call keeps the fitted cut and an answer cut by the output limit stays cut (graders, classifiers). */
  NONE = 'none',
  /** An oversized file is read in parts and answered from notes, and a cut answer is continued. */
  NOTES = 'notes',
  /** As NOTES, and a request that applies to every part (translate, rewrite, copy) is carried out part by part. */
  FULL = 'full',
}
