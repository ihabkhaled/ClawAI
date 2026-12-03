import {
  HIGHLIGHT_UPLOAD_ATOM_BYTES,
  HIGHLIGHT_UPLOAD_EBML,
  HIGHLIGHT_UPLOAD_FIRST_ATOMS,
  HIGHLIGHT_UPLOAD_FTYP_OFFSET,
} from '../constants/highlight-upload-check.constants';

/**
 * The container family the first bytes of a file claim, or null when they claim none we take.
 * This runs before anything else touches the file (the scan, ffprobe): a file that is not an MP4, MOV,
 * WebM or Matroska by its own bytes is refused first. The extension, the browser's content type and the
 * user's file name are never looked at.
 */
export function highlightUploadSniff(head: Uint8Array): 'ISO_BMFF' | 'EBML' | null {
  const bytes = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  const atomEnd = HIGHLIGHT_UPLOAD_FTYP_OFFSET + HIGHLIGHT_UPLOAD_ATOM_BYTES;
  if (
    bytes.length >= atomEnd &&
    HIGHLIGHT_UPLOAD_FIRST_ATOMS.includes(
      bytes.toString('latin1', HIGHLIGHT_UPLOAD_FTYP_OFFSET, atomEnd),
    )
  ) {
    return 'ISO_BMFF';
  }
  if (
    bytes.length >= HIGHLIGHT_UPLOAD_EBML.length &&
    bytes.subarray(0, HIGHLIGHT_UPLOAD_EBML.length).equals(HIGHLIGHT_UPLOAD_EBML)
  ) {
    return 'EBML';
  }
  return null;
}
