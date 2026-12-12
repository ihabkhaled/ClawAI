/** Why a chunked upload was refused at init; the value is the `reason` label of its counter. */
export enum ChunkedUploadRefusal {
  TOO_MANY_SESSIONS = 'too_many_sessions',
}
