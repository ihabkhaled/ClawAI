/** The three model lists of the Live policy; each value is the policy field it edits. */
export enum LiveModelChainKind {
  SUMMARY = 'summaryModelChain',
  VISION = 'visionModelChain',
  COUNCIL = 'councilModelChain',
}

/** One step up or down a chain. */
export enum LiveModelChainDirection {
  UP = -1,
  DOWN = 1,
}
