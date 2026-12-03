import {
  FILE_SCAN_AC3,
  FILE_SCAN_BOX_OFFSET,
  FILE_SCAN_BOX_TYPES,
  FILE_SCAN_EBML,
  FILE_SCAN_FLAC,
  FILE_SCAN_FLV,
  FILE_SCAN_ID3,
  FILE_SCAN_OGG,
  FILE_SCAN_RIFF_BYTES,
  FILE_SCAN_TS_PACKET_BYTES,
  FILE_SCAN_TS_PACKETS,
  FILE_SCAN_TS_SYNC,
} from '../constants/file-scan.constants';
import type { LiveMediaContainer } from '../types/file-scan.types';

function startsWith(bytes: Buffer, prefix: Buffer): boolean {
  return bytes.length >= prefix.length && bytes.subarray(0, prefix.length).equals(prefix);
}

/** RIFF....WAVE: the 12-byte header of a WAV. */
export function isRiffWave(head: Uint8Array): boolean {
  const bytes = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  return (
    bytes.length >= FILE_SCAN_RIFF_BYTES &&
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WAVE'
  );
}

function isTransportStream(bytes: Buffer): boolean {
  for (let packet = 0; packet < FILE_SCAN_TS_PACKETS; packet += 1) {
    if (bytes[packet * FILE_SCAN_TS_PACKET_BYTES] !== FILE_SCAN_TS_SYNC) return false;
  }
  return true;
}

/**
 * The container family the first bytes of Live's media claim, or null. The families are the ones ffmpeg is allowed
 * to open there (`FFMPEG_INPUT_GUARD`: mov, matroska, webm, mpegts, flv, aac, mp3, ac3, eac3, ogg, wav, flac) and
 * nothing that names more files: an HLS playlist, a concat script, a page, a program or an archive has no
 * family. The sniff decides before the scan and before ffmpeg; the extension and every header are never read.
 */
export function liveMediaSniff(head: Uint8Array): LiveMediaContainer | null {
  const bytes = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  const box = bytes.toString('latin1', FILE_SCAN_BOX_OFFSET, FILE_SCAN_BOX_OFFSET + 4);
  if (bytes.length >= FILE_SCAN_BOX_OFFSET + 4 && FILE_SCAN_BOX_TYPES.includes(box)) {
    return 'ISO_BMFF';
  }
  if (startsWith(bytes, FILE_SCAN_EBML)) return 'EBML';
  if (isTransportStream(bytes)) return 'MPEG_TS';
  if (startsWith(bytes, FILE_SCAN_FLV)) return 'FLV';
  if (startsWith(bytes, FILE_SCAN_OGG)) return 'OGG';
  if (startsWith(bytes, FILE_SCAN_FLAC)) return 'FLAC';
  if (isRiffWave(bytes)) return 'WAV';
  if (startsWith(bytes, FILE_SCAN_ID3)) return 'ID3';
  if (startsWith(bytes, FILE_SCAN_AC3)) return 'AC3';
  // An MPEG audio or ADTS frame: eleven set bits of sync.
  return bytes.length >= 2 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0
    ? 'MPEG_AUDIO'
    : null;
}
