/** The billed effects of a turn. Each is counted apart: the n-th of a kind is claimed once. */
export enum TurnChargeKind {
  /** A credit hold settled, so money leaves the wallet. */
  CREDIT = 'credit',
  /** Tokens added to the plan's quota windows. */
  USAGE = 'usage',
  /** An image, video, audio or file generation, which its own service bills. */
  GENERATION = 'generation',
  /** A picture or a sound the media tools made, so a delivery after a restart does not make it again. */
  MEDIA = 'media',
}
