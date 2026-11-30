/** Why a candidate did not become a clip (`highlight_candidates.details.dropReason`). */
export enum HighlightDropReason {
  /** Fewer judges scored it than the policy's minimum. A missing score is never a zero. */
  UNDER_QUORUM = 'UNDER_QUORUM',
  /** Below the absolute quality floor. */
  LOW_QUALITY = 'LOW_QUALITY',
  /** No judge would publish it. */
  NOT_RECOMMENDED = 'NOT_RECOMMENDED',
  /** Judges said it is an advert, an outro or a request to subscribe, follow or visit. */
  PROMOTIONAL = 'PROMOTIONAL',
  /** Two vision judges said the frames do not show what is claimed. */
  UNSUPPORTED = 'UNSUPPORTED',
  /** The same moment as a better candidate. */
  DUPLICATE = 'DUPLICATE',
  /** Good enough, but better ones filled the requested count. */
  NOT_SELECTED = 'NOT_SELECTED',
}
