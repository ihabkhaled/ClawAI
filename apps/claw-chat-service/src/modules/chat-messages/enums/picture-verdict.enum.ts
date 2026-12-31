/** What the checking model says about one picture. Only SHOW is ever shown. */
export enum PictureVerdict {
  SHOW = 'SHOW',
  /** A visible watermark, stock-agency mark, copyright line or signature. */
  PROTECTED = 'PROTECTED',
  UNSAFE = 'UNSAFE',
  /** A logo, an advert, a screenshot of text: nothing to look at. */
  NOT_USEFUL = 'NOT_USEFUL',
}
