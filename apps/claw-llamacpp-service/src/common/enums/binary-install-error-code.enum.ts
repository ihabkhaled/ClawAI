/** Why a llama.cpp binary install was refused. The installer never runs what it could not verify. */
export enum BinaryInstallErrorCode {
  /** The pinned SHA-256 is missing, all zeros or not 64 hex characters. */
  ARCHIVE_HASH_INVALID = 'BINARY_ARCHIVE_HASH_INVALID',
  /** The downloaded archive does not hash to the pinned SHA-256. */
  ARCHIVE_HASH_MISMATCH = 'BINARY_ARCHIVE_HASH_MISMATCH',
  /** The download, or a redirect of it, points outside the GitHub release hosts or is not https. */
  DOWNLOAD_HOST_NOT_ALLOWED = 'BINARY_DOWNLOAD_HOST_NOT_ALLOWED',
  DOWNLOAD_TOO_MANY_REDIRECTS = 'BINARY_DOWNLOAD_TOO_MANY_REDIRECTS',
  DOWNLOAD_TOO_LARGE = 'BINARY_DOWNLOAD_TOO_LARGE',
  DOWNLOAD_FAILED = 'BINARY_DOWNLOAD_FAILED',
}
