import {
  HIGHLIGHT_SOURCE_FLV,
  HIGHLIGHT_SOURCE_TS_PACKET_BYTES,
  HIGHLIGHT_SOURCE_TS_PACKETS,
  HIGHLIGHT_SOURCE_TS_SYNC,
} from '../constants/highlight-upload-check.constants';
import type { HighlightSourceContainer } from '../types/highlight-upload-check.types';
import { highlightUploadSniff } from './highlight-upload-sniff.utility';

function isTransportStream(bytes: Buffer): boolean {
  for (let packet = 0; packet < HIGHLIGHT_SOURCE_TS_PACKETS; packet += 1) {
    if (bytes[packet * HIGHLIGHT_SOURCE_TS_PACKET_BYTES] !== HIGHLIGHT_SOURCE_TS_SYNC) return false;
  }
  return true;
}

/**
 * The container family the first bytes of a downloaded source claim, or null when they claim none a download can
 * be. It runs before the scan and before ffprobe (audit gap G3): an HTML error page, a playlist or a program saved
 * under a `.mp4` name is refused first. The extension is never looked at. MP4/MOV and Matroska/WebM are the upload
 * check's own sniff; MPEG-TS and FLV are added because a download can be one (an upload still cannot).
 */
export function highlightSourceSniff(head: Uint8Array): HighlightSourceContainer | null {
  const family = highlightUploadSniff(head);
  if (family !== null) return family;
  const bytes = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  if (
    bytes.length >= HIGHLIGHT_SOURCE_FLV.length &&
    bytes.subarray(0, HIGHLIGHT_SOURCE_FLV.length).equals(HIGHLIGHT_SOURCE_FLV)
  ) {
    return 'FLV';
  }
  return isTransportStream(bytes) ? 'MPEG_TS' : null;
}
