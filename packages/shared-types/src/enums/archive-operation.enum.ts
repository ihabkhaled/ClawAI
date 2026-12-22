/** What chat-service asks file-service to do with an uploaded archive (ADR-312). */
export enum ArchiveOperationAction {
  /** Open the archive with a password so its files can be read. Delivers nothing. */
  UNLOCK = 'UNLOCK',
  /** Give the files back: the single file as it is, several in one archive. */
  EXTRACT = 'EXTRACT',
  /** Pack the files into a new ZIP or 7z. */
  REPACKAGE = 'REPACKAGE',
}

/** How the delivered archive is protected. */
export enum ArchiveOutputProtection {
  NONE = 'NONE',
  /** The same password that opens the source archive. */
  SOURCE = 'SOURCE',
  /** A password the user chose for the new archive. */
  PASSWORD = 'PASSWORD',
}

/** How an archive request ended. The chat shows a translated sentence per code. */
export enum ArchiveResultCode {
  DELIVERED = 'DELIVERED',
  UNLOCKED = 'UNLOCKED',
  PASSWORD_REQUIRED = 'PASSWORD_REQUIRED',
  WRONG_PASSWORD = 'WRONG_PASSWORD',
  /** Protection was asked for but no password for the new archive was given. */
  NEW_PASSWORD_NEEDED = 'NEW_PASSWORD_NEEDED',
  /** ZIP passwords must be printable ASCII and at most 99 characters. */
  NEW_PASSWORD_UNSUPPORTED = 'NEW_PASSWORD_UNSUPPORTED',
  STILL_PROCESSING = 'STILL_PROCESSING',
  TOO_LARGE = 'TOO_LARGE',
  TOO_MANY_FILES = 'TOO_MANY_FILES',
  /** No file of the archive can be delivered (all skipped, or it is empty). */
  NOTHING_TO_PACK = 'NOTHING_TO_PACK',
  SCANNER_UNAVAILABLE = 'SCANNER_UNAVAILABLE',
  /** The archive itself was refused (bomb, traversal, damaged); `reasonCode` says why. */
  REFUSED = 'REFUSED',
  FAILED = 'FAILED',
  /** A format that cannot be created (RAR, TAR, ...) was asked for. */
  OUTPUT_FORMAT_UNSUPPORTED = 'OUTPUT_FORMAT_UNSUPPORTED',
}

/** The format of the new archive the user asked for; absent means the default, ZIP. */
export enum ArchiveOutputFormat {
  ZIP = 'ZIP',
  SEVEN_ZIP = 'SEVEN_ZIP',
  /** Anything else: it is refused, never silently replaced. */
  UNSUPPORTED = 'UNSUPPORTED',
}
