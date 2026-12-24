import type { MessageSpeechSegment } from '@/types/message-speech.types';
import { saveBlobDownload } from '@/utilities/file-download.utility';
import { getAudioDownloadFilename } from '@/utilities/media-generation.utility';

/** The file name of one part: the usual audio name, numbered when the reading has several. */
export function speechSegmentFilename(segment: MessageSpeechSegment, total: number): string {
  const name = getAudioDownloadFilename(segment.mimeType);
  return total > 1 ? name.replace(/\./u, `-${String(segment.index + 1)}.`) : name;
}

/** Hands one fetched part to the browser's download. */
export function saveSpeechSegment(blob: Blob, segment: MessageSpeechSegment, total: number): void {
  saveBlobDownload(blob, speechSegmentFilename(segment, total));
}
