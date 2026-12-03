/**
 * yt-dlp skipped a recorded video because it is larger than the size the safety scan can take
 * (`YTDLP_RECORDED_MAX_FILESIZE`). A code, never yt-dlp's text.
 */
export class RecordedVideoTooLargeError extends Error {
  constructor() {
    super('LIVE_RECORDED_TOO_LARGE');
    this.name = 'RecordedVideoTooLargeError';
  }
}
