/** One kind of metered research call. A bounded metric label. */
export enum ResearchSpendKind {
  SEARCH = 'SEARCH',
  PLATFORM = 'PLATFORM',
  FETCH = 'FETCH',
  EXTRACT = 'EXTRACT',
  /** Speech to text of linked media (ADR-251): units are SECONDS and the cost is measured. */
  MEDIA = 'MEDIA',
}
