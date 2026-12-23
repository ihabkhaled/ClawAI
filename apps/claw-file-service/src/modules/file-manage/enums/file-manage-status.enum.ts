export enum FileManageDeleteStatus {
  /** The listed files go only after the user confirms. */
  NEEDS_CONFIRM = 'NEEDS_CONFIRM',
  /** Several files match the name: the user picks. Nothing can be confirmed. */
  CHOOSE = 'CHOOSE',
  NOT_FOUND = 'NOT_FOUND',
}

export enum FileManageResultStatus {
  DELETED = 'DELETED',
  PARTIAL = 'PARTIAL',
  FAILED = 'FAILED',
}
