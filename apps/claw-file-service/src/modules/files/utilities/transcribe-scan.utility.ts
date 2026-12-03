import {
  TRANSCRIBE_SCAN_NAME,
  TRANSCRIBE_SCAN_VIDEO_MIME_BY_EXTENSION,
} from '../constants/byte-scan.constants';
import {
  type RecordingScanTarget,
  type TranscribeReadClassification,
} from '../types/transcribe-read.types';
import { fileExtension } from './transcribe-read-media.utility';

/**
 * The neutral name and the type to scan a recording as. The caller's own name is never used: it can be a
 * path or come from a link, and nothing here stores or serves it. The extension (already vetted by
 * `classifyReadMedia`) picks the video type; audio keeps the type that classification resolved.
 */
export function recordingScanTarget(
  classification: TranscribeReadClassification,
  fileName: string,
): RecordingScanTarget {
  const extension = fileExtension(fileName);
  return {
    filename: `${TRANSCRIBE_SCAN_NAME}.${extension}`,
    mimeType:
      classification.kind === 'audio'
        ? classification.mimeType
        : (TRANSCRIBE_SCAN_VIDEO_MIME_BY_EXTENSION.get(extension) ?? ''),
  };
}
