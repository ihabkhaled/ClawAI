/** What kind of publisher a source is (B5 source scoring). */
export enum SourceClass {
  OFFICIAL = 'OFFICIAL',
  ACADEMIC = 'ACADEMIC',
  REFERENCE = 'REFERENCE',
  NEWS = 'NEWS',
  TECHNICAL = 'TECHNICAL',
  COMMERCE = 'COMMERCE',
  FORUM = 'FORUM',
  SOCIAL = 'SOCIAL',
  VIDEO = 'VIDEO',
  /** None of the known kinds. */
  WEB = 'WEB',
}
