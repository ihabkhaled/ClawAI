import { Logger } from '@nestjs/common';
import type { ArchiveFormat } from '../enums/archive-format.enum';
import { ScanStreamMediaClass } from '../enums/scan-stream-media-class.enum';
import type { FileValidationResult } from '../../modules/files/types/file-security.types';
import { acceptedArchiveFormats, sniffArchiveFormat } from './archive-format.utility';
import { decodeUtf16 } from './text-decode.utility';
import { isMpegAudioFrame, isStreamOnlyContainer } from './media-stream-containers.utility';
import {
  AAC_ADTS_SECOND_BYTES,
  ANNEX_B_START_CODE_LONG,
  ANNEX_B_START_CODE_SHORT,
  AUDIO_MIME_DETECTION_ALIASES,
  AVIF_MAJOR_BRANDS,
  BMP_SIGNATURE,
  DANGEROUS_EXTENSIONS,
  EBML_DOCTYPE_SCAN_BYTES,
  EBML_HEADER,
  HEIC_MAJOR_BRANDS,
  HEIF_GENERIC_MAJOR_BRANDS,
  HEVC_NAL_TYPE_MASK,
  HEVC_NAL_TYPE_SHIFT,
  HEVC_PARAMETER_SET_NAL_TYPES,
  IMAGE_MIME_DETECTION_ALIASES,
  M4A_MAJOR_BRANDS,
  MATROSKA_DOCTYPE,
  MAX_FILENAME_LENGTH,
  MIME_TO_MAGIC_BYTES,
  MP3_FRAME_SYNC_SECOND_BYTES,
  MP4_MAJOR_BRANDS,
  PARQUET_MAGIC,
  STL_COUNT_BYTES,
  STL_HEADER_BYTES,
  STL_TEXT_FACET,
  STL_TEXT_START,
  STL_TRIANGLE_BYTES,
  TEXT_FORMAT_HEAD_BYTES,
  TEXT_FORMAT_START,
  TIFF_BIG_ENDIAN_SIGNATURE,
  TIFF_LITTLE_ENDIAN_SIGNATURE,
  VIDEO_MIME_DETECTION_ALIASES,
  WEBM_DOCTYPE,
} from '../../modules/files/constants/file-security.constants';

import {
  MIME_TYPE_PARQUET,
  MIME_TYPE_STL,
} from '../../modules/files/constants/file-processing.constants';

const logger = new Logger('FileValidator');

export function validateFilename(filename: string): FileValidationResult {
  if (!filename || filename.length === 0) {
    return { valid: false, reason: 'empty_filename' };
  }

  if (filename.length > MAX_FILENAME_LENGTH) {
    return { valid: false, reason: 'filename_too_long' };
  }

  if (/[<>:"|?*]/.test(filename) || hasControlChars(filename)) {
    return { valid: false, reason: 'invalid_characters' };
  }

  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return { valid: false, reason: 'path_traversal_attempt' };
  }

  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  if (DANGEROUS_EXTENSIONS.has(ext)) {
    // The name is the caller's and may come from a link: log the extension only.
    logger.warn(`validateFilename: dangerous extension blocked — "${ext}"`);
    return { valid: false, reason: `dangerous_extension: ${ext}` };
  }

  return /\.(exe|bat|cmd|com|scr|pif|vbs|vbe|wsf|wsh|msi|dll|sys)\.?/i.test(filename)
    ? { valid: false, reason: 'double_extension_attack' }
    : { valid: true, reason: 'ok' };
}

export function sanitizeFilename(filename: string): string {
  const basename = filename.replace(/^.*[\\/]/, '');
  const cleaned = replaceUnsafeChars(basename);
  const collapsed = cleaned.replaceAll(/_{2,}/g, '_');
  return collapsed.slice(0, MAX_FILENAME_LENGTH);
}

export async function validateMagicBytes(
  buffer: Buffer,
  declaredMimeType: string,
): Promise<FileValidationResult> {
  if (declaredMimeType.startsWith('video/')) {
    return validateDetectedVideoContainer(buffer, declaredMimeType);
  }
  if (Object.hasOwn(IMAGE_MIME_DETECTION_ALIASES, declaredMimeType)) {
    return validateDetectedImageContainer(buffer, declaredMimeType);
  }
  // B6a — without this, "audio/wav" is an unchecked MIME and any bytes at all
  // ride in under that name.
  if (declaredMimeType.startsWith('audio/')) {
    return validateDetectedAudioContainer(buffer, declaredMimeType);
  }
  const expectedSignatures = Object.entries(MIME_TO_MAGIC_BYTES).find(
    ([k]) => k === declaredMimeType,
  )?.[1];
  if (!expectedSignatures) {
    const isNamed = matchesNamedFormat(buffer, declaredMimeType);
    if (isNamed !== null) {
      return isNamed
        ? { valid: true, reason: 'magic_bytes_match' }
        : { valid: false, reason: `mime_magic_mismatch: declared ${declaredMimeType}` };
    }
    const acceptedFormats = acceptedArchiveFormats(declaredMimeType);
    if (acceptedFormats !== undefined) {
      return validateArchiveSignature(buffer, declaredMimeType, acceptedFormats);
    }
    logger.debug(`validateMagicBytes: no signature check for ${declaredMimeType}`);
    return { valid: true, reason: 'no_signature_check' };
  }

  for (const sig of expectedSignatures) {
    if (buffer.length >= sig.length && buffer.subarray(0, sig.length).equals(sig)) {
      return { valid: true, reason: 'magic_bytes_match' };
    }
  }

  logger.warn(
    `validateMagicBytes: MISMATCH — declared ${declaredMimeType} but magic bytes don't match`,
  );
  return { valid: false, reason: `mime_magic_mismatch: declared ${declaredMimeType}` };
}

/** Parquet, STL and the text formats that open with their own name. Null: the type is neither. */
function matchesNamedFormat(buffer: Buffer, mimeType: string): boolean | null {
  if (mimeType === MIME_TYPE_PARQUET) {
    const size = PARQUET_MAGIC.length;
    return (
      buffer.length > 2 * size &&
      buffer.subarray(0, size).equals(PARQUET_MAGIC) &&
      buffer.subarray(-size).equals(PARQUET_MAGIC)
    );
  }
  if (mimeType === MIME_TYPE_STL) {
    return isBinaryStl(buffer) || isTextStl(buffer);
  }
  const start = TEXT_FORMAT_START.get(mimeType);
  if (start === undefined) {
    return null;
  }
  const head = buffer.subarray(0, TEXT_FORMAT_HEAD_BYTES);
  return start.test(textHead(head).trimStart());
}

/** The first characters, or '' for bytes that are no text: a zero byte is one only outside UTF-16. */
function textHead(head: Buffer): string {
  const text = decodeUtf16(head) ?? (head.includes(0) ? '' : new TextDecoder().decode(head));
  return text.includes('\0') ? '' : text;
}

/** A binary mesh has no signature: its size must be what its own triangle count says, to the byte. */
function isBinaryStl(buffer: Buffer): boolean {
  const meshStart = STL_HEADER_BYTES + STL_COUNT_BYTES;
  return (
    buffer.length > meshStart &&
    buffer.length === meshStart + buffer.readUInt32LE(STL_HEADER_BYTES) * STL_TRIANGLE_BYTES
  );
}

function isTextStl(buffer: Buffer): boolean {
  const head = buffer.subarray(0, TEXT_FORMAT_HEAD_BYTES);
  const text = head.includes(0) ? '' : new TextDecoder().decode(head);
  return STL_TEXT_START.test(text) && STL_TEXT_FACET.test(text);
}

/**
 * The first bytes of a recording that is scanned as a stream (ADR-262 addendum): is it a recording container the
 * declared class may hold? A stream carries a class, not a MIME type, so this asks "is it any container of this
 * class", and then the wider list of `isStreamRecordingContainer`. `totalBytes` is the declared size of the whole
 * body, which bounds an atom size.
 */
export function validateMediaClassHead(
  buffer: Buffer,
  mediaClass: ScanStreamMediaClass,
  totalBytes: number,
): FileValidationResult {
  const detected =
    mediaClass === ScanStreamMediaClass.VIDEO
      ? detectVideoMimeType(buffer)
      : detectAudioMimeType(buffer);
  if (detected !== undefined || isStreamRecordingContainer(buffer, mediaClass, totalBytes)) {
    return { valid: true, reason: 'magic_bytes_match' };
  }
  logger.warn(
    `validateMediaClassHead: MISMATCH — declared ${mediaClass} but magic bytes don't match`,
  );
  return { valid: false, reason: `mime_magic_mismatch: declared ${mediaClass}` };
}

// What the STREAM scan takes on top of the upload detectors, and an upload never does. Either class: an ISO base
// media file of any brand list this service knows (a sound-only recording can carry a video brand and the other way
// round), Matroska, and `isStreamOnlyContainer`. Audio only: the other MPEG audio frame headers.
function isStreamRecordingContainer(
  buffer: Buffer,
  mediaClass: ScanStreamMediaClass,
  totalBytes: number,
): boolean {
  return (
    isIsoBaseMedia(buffer) ||
    isM4a(buffer) ||
    isMatroska(buffer) ||
    isStreamOnlyContainer(buffer, totalBytes) ||
    (mediaClass === ScanStreamMediaClass.AUDIO && isMpegAudioFrame(buffer))
  );
}

// Batch A2 — 7z, RAR, tar, gzip, bzip2, xz. A tar has no offset-0 signature
// and a RAR has two, so these are sniffed rather than looked up; a `.tgz`
// declared `application/x-gtar` may be either a tar or a gzip.
function validateArchiveSignature(
  buffer: Buffer,
  declaredMimeType: string,
  acceptedFormats: readonly ArchiveFormat[],
): FileValidationResult {
  const detected = sniffArchiveFormat(buffer);
  if (detected !== null && acceptedFormats.includes(detected)) {
    return { valid: true, reason: 'magic_bytes_match' };
  }
  logger.warn(
    `validateMagicBytes: MISMATCH — declared ${declaredMimeType} but bytes are ${detected ?? 'not an archive'}`,
  );
  return { valid: false, reason: `mime_magic_mismatch: declared ${declaredMimeType}` };
}

async function validateDetectedVideoContainer(
  buffer: Buffer,
  declaredMimeType: string,
): Promise<FileValidationResult> {
  const acceptedDetectedMimes = Object.entries(VIDEO_MIME_DETECTION_ALIASES).find(
    ([mimeType]) => mimeType === declaredMimeType,
  )?.[1];
  const detectedMime = detectVideoMimeType(buffer);
  if (acceptedDetectedMimes?.includes(detectedMime ?? '') === true) {
    return { valid: true, reason: 'magic_bytes_match' };
  }
  logger.warn(
    `validateMagicBytes: MISMATCH — declared ${declaredMimeType} but magic bytes don't match`,
  );
  return { valid: false, reason: `mime_magic_mismatch: declared ${declaredMimeType}` };
}

// HEIC / HEIF / AVIF / TIFF / BMP: detect what the bytes really are, then check
// the declared MIME is allowed to be that (the same shape as video and audio).
function validateDetectedImageContainer(
  buffer: Buffer,
  declaredMimeType: string,
): FileValidationResult {
  const acceptedDetectedMimes = Object.entries(IMAGE_MIME_DETECTION_ALIASES).find(
    ([mimeType]) => mimeType === declaredMimeType,
  )?.[1];
  const detectedMime = detectImageMimeType(buffer);
  if (acceptedDetectedMimes?.includes(detectedMime ?? '') === true) {
    return { valid: true, reason: 'magic_bytes_match' };
  }
  logger.warn(
    `validateMagicBytes: MISMATCH — declared ${declaredMimeType} but magic bytes don't match`,
  );
  return { valid: false, reason: `mime_magic_mismatch: declared ${declaredMimeType}` };
}

function detectImageMimeType(buffer: Buffer): string | undefined {
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12).toLowerCase();
    if (HEIC_MAJOR_BRANDS.has(brand)) {
      return 'image/heic';
    }
    if (AVIF_MAJOR_BRANDS.has(brand)) {
      return 'image/avif';
    }
    return HEIF_GENERIC_MAJOR_BRANDS.has(brand) ? 'image/heif' : undefined;
  }
  const head = buffer.subarray(0, TIFF_LITTLE_ENDIAN_SIGNATURE.length);
  if (head.equals(TIFF_LITTLE_ENDIAN_SIGNATURE) || head.equals(TIFF_BIG_ENDIAN_SIGNATURE)) {
    return 'image/tiff';
  }
  return buffer.subarray(0, BMP_SIGNATURE.length).equals(BMP_SIGNATURE) ? 'image/bmp' : undefined;
}

function detectVideoMimeType(buffer: Buffer): string | undefined {
  if (isIsoBaseMedia(buffer)) {
    return buffer.toString('ascii', 8, 12).toLowerCase() === 'qt  '
      ? 'video/quicktime'
      : 'video/mp4';
  }
  if (isWebm(buffer)) {
    return 'video/webm';
  }
  if (isAvi(buffer)) {
    return 'video/vnd.avi';
  }
  if (isMatroska(buffer)) {
    return 'video/x-matroska';
  }
  if (isMpeg(buffer)) {
    return 'video/mpeg';
  }
  return isRawHevc(buffer) ? 'video/hevc' : undefined;
}

// EBML header whose DocType is "matroska" (a WebM carries "webm" instead).
function isMatroska(buffer: Buffer): boolean {
  const head = buffer.subarray(0, EBML_DOCTYPE_SCAN_BYTES);
  return (
    head.subarray(0, EBML_HEADER.length).equals(EBML_HEADER) &&
    head.includes(MATROSKA_DOCTYPE) &&
    !head.includes(WEBM_DOCTYPE)
  );
}

// A raw HEVC elementary stream (.hevc / .h265): an Annex B start code and then a
// VPS, SPS or PPS NAL unit. H.264 shares the start code but not the NAL types.
function isRawHevc(buffer: Buffer): boolean {
  let nalOffset: number;
  if (buffer.subarray(0, ANNEX_B_START_CODE_LONG.length).equals(ANNEX_B_START_CODE_LONG)) {
    nalOffset = ANNEX_B_START_CODE_LONG.length;
  } else if (buffer.subarray(0, ANNEX_B_START_CODE_SHORT.length).equals(ANNEX_B_START_CODE_SHORT)) {
    nalOffset = ANNEX_B_START_CODE_SHORT.length;
  } else {
    return false;
  }
  return (
    buffer.length > nalOffset &&
    HEVC_PARAMETER_SET_NAL_TYPES.has(
      (buffer.readUInt8(nalOffset) >> HEVC_NAL_TYPE_SHIFT) & HEVC_NAL_TYPE_MASK,
    )
  );
}

function isIsoBaseMedia(buffer: Buffer): boolean {
  if (buffer.length < 12 || buffer.toString('ascii', 4, 8) !== 'ftyp') {
    return false;
  }
  const majorBrand = buffer.toString('ascii', 8, 12).toLowerCase();
  return majorBrand === 'qt  ' || MP4_MAJOR_BRANDS.has(majorBrand);
}

function isWebm(buffer: Buffer): boolean {
  const hasEbmlHeader =
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3;
  return hasEbmlHeader && buffer.subarray(0, 4096).includes(Buffer.from('webm'));
}

function isAvi(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'AVI '
  );
}

function isMpeg(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x00 &&
    buffer[1] === 0x00 &&
    buffer[2] === 0x01 &&
    (buffer[3] === 0xb3 || buffer[3] === 0xba)
  );
}

async function validateDetectedAudioContainer(
  buffer: Buffer,
  declaredMimeType: string,
): Promise<FileValidationResult> {
  const acceptedDetectedMimes = Object.entries(AUDIO_MIME_DETECTION_ALIASES).find(
    ([mimeType]) => mimeType === declaredMimeType,
  )?.[1];
  const detectedMime = detectAudioMimeType(buffer);
  if (acceptedDetectedMimes?.includes(detectedMime ?? '') === true) {
    return { valid: true, reason: 'magic_bytes_match' };
  }
  logger.warn(
    `validateMagicBytes: MISMATCH — declared ${declaredMimeType} but magic bytes don't match`,
  );
  return { valid: false, reason: `mime_magic_mismatch: declared ${declaredMimeType}` };
}

function detectAudioMimeType(buffer: Buffer): string | undefined {
  if (isRiffWave(buffer)) {
    return 'audio/wav';
  }
  if (isOgg(buffer)) {
    return 'audio/ogg';
  }
  if (isFlac(buffer)) {
    return 'audio/flac';
  }
  if (isM4a(buffer)) {
    return 'audio/mp4';
  }
  if (isWebm(buffer)) {
    return 'audio/webm';
  }
  if (isMp3(buffer)) {
    return 'audio/mpeg';
  }
  return isAacAdts(buffer) ? 'audio/aac' : undefined;
}

// 'RIFF' at 0 and 'WAVE' at 8. The 'WAVE' half is what separates a WAV from a
// WebP or an AVI, which share the RIFF prefix.
function isRiffWave(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WAVE'
  );
}

function isOgg(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'OggS';
}

function isFlac(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'fLaC';
}

// 'ftyp' at offset 4 with an audio-capable brand at offset 8 — the same
// ISO base-media shape isIsoBaseMedia() checks for video.
function isM4a(buffer: Buffer): boolean {
  return buffer.length < 12 || buffer.toString('ascii', 4, 8) !== 'ftyp'
    ? false
    : M4A_MAJOR_BRANDS.has(buffer.toString('ascii', 8, 12).toLowerCase());
}

// Either an ID3 tag at offset 0 or a bare MPEG Layer III frame sync.
function isMp3(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer.toString('ascii', 0, 3) === 'ID3'
    ? true
    : buffer.length >= 2 && buffer[0] === 0xff && MP3_FRAME_SYNC_SECOND_BYTES.has(buffer[1] ?? 0);
}

function isAacAdts(buffer: Buffer): boolean {
  return buffer.length >= 2 && buffer[0] === 0xff && AAC_ADTS_SECOND_BYTES.has(buffer[1] ?? 0);
}

export function detectZipBomb(buffer: Buffer): FileValidationResult {
  if (buffer.length < 100) {
    return { valid: true, reason: 'too_small_for_bomb' };
  }

  const isZip =
    buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  if (!isZip) {
    return { valid: true, reason: 'not_archive' };
  }

  if (buffer.length < 1000 && buffer.toString('utf-8').includes('\x00'.repeat(100))) {
    logger.warn('detectZipBomb: suspicious null byte pattern in small archive');
    return { valid: false, reason: 'suspicious_archive_pattern' };
  }

  return { valid: true, reason: 'archive_ok' };
}

function hasControlChars(str: string): boolean {
  for (const ch of str) {
    if ((ch.codePointAt(0) ?? 0) < 0x20) {
      return true;
    }
  }
  return false;
}

function replaceUnsafeChars(str: string): string {
  let result = '';
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    result += code < 0x20 || '<>:"|?*'.includes(ch) ? '_' : ch;
  }
  return result;
}
