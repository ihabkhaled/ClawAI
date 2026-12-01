/** Who a research pass was run for: the authors' own requests, or a review that reopened research. */
export type ResearchPassKind = 'author' | 'review';

/** What a model-written query is checked against (ADR-244). */
export type ResearchQueryProof = {
  /** The owner's own words (topic box, their chat turns): the only proof a link or secret may be in a query. */
  ownerTexts: readonly string[];
  /** Text the owner did not type (evidence, assistant turns, attached files): a query copied from it is refused. */
  evidenceItems: readonly string[];
  /** The shared chat's attached files: no long run of one may leave in a query, whatever is added around it. */
  privateTexts: readonly string[];
};
