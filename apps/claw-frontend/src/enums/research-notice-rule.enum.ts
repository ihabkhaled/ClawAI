/** How a stored research text that matched a rule is turned into a sentence. */
export enum ResearchNoticeRuleKind {
  /** The rule's key; named groups become its parameters, `detail` is shown beside it. */
  PLAIN = 'PLAIN',
  /** The sentence is chosen from the `reason` group (why a page was not read). */
  PAGE_REASON = 'PAGE_REASON',
  /** A lowered research depth: the level, then the sentence for its reason. */
  DEPTH = 'DEPTH',
  /** A background research note: the rule's key, then why the job stopped. */
  DEEP = 'DEEP',
}
