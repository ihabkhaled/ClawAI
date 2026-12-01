import type { SpeechRefusal } from '../enums/speech-refusal.enum';

/** Stops a download with the reason the user is told. */
export class MediaDownloadRefusedError extends Error {
  constructor(readonly reason: SpeechRefusal) {
    super(reason);
    this.name = 'MediaDownloadRefusedError';
  }
}
