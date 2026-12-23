export const MAX_FILENAME_LENGTH = 255;

export const DANGEROUS_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.scr',
  '.pif',
  '.vbs',
  '.vbe',
  '.wsf',
  '.wsh',
  '.msi',
  '.msp',
  '.dll',
  '.sys',
  '.drv',
  '.cpl',
  '.inf',
  '.reg',
  '.ps1',
  '.psm1',
  '.psd1',
  '.gadget',
  '.hta',
  '.lnk',
  '.scf',
  '.url',
  '.jar',
  '.jnlp',
  '.application',
  '.appref-ms',
  '.action',
  '.command',
  '.workflow',
]);

// The start of a picture, then its first block, whichever that is: ffmpeg writes a comment (FE) first and
// Photoshop its own data (ED). A block is C0 to FE.
const JPEG_SIGNATURES: Buffer[] = Array.from({ length: 0xfe - 0xc0 + 1 }, (_, index) =>
  Buffer.from([0xff, 0xd8, 0xff, 0xc0 + index]),
);

export const MIME_TO_MAGIC_BYTES: Record<string, Buffer[]> = {
  'application/pdf': [Buffer.from([0x25, 0x50, 0x44, 0x46])],
  'image/png': [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  'image/jpeg': JPEG_SIGNATURES,
  'image/gif': [Buffer.from('GIF87a'), Buffer.from('GIF89a')],
  'image/webp': [Buffer.from('RIFF')],
  'application/zip': [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
  // Unchecked until batch A2, so any bytes rode in under this label.
  'application/x-zip-compressed': [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  ],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  ],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': [
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  ],
};

export const VIDEO_MIME_DETECTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'video/mp4': ['video/mp4'],
  'video/quicktime': ['video/quicktime'],
  'video/mov': ['video/quicktime'],
  'video/webm': ['video/webm'],
  'video/x-msvideo': ['video/vnd.avi'],
  'video/avi': ['video/vnd.avi'],
  'video/mpeg': ['video/mpeg'],
  // Container-compatible families: a 3GP or an iTunes M4V is an ISO base-media
  // file, which the detector reports as mp4.
  'video/3gpp': ['video/mp4'],
  'video/3gpp2': ['video/mp4'],
  'video/x-m4v': ['video/mp4'],
  'video/x-matroska': ['video/x-matroska'],
  'video/hevc': ['video/hevc'],
  'video/h265': ['video/hevc'],
};

// Stills converted to JPEG at upload. Each declared label may really be one of
// these detected containers (HEIF and AVIF share the ISO base-media shape, and
// the major brand does not always match the extension).
export const IMAGE_MIME_DETECTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'image/heic': ['image/heic', 'image/heif'],
  'image/heif': ['image/heic', 'image/heif'],
  'image/heic-sequence': ['image/heic', 'image/heif'],
  'image/heif-sequence': ['image/heic', 'image/heif'],
  'image/avif': ['image/avif', 'image/heif'],
  'image/tiff': ['image/tiff'],
  'image/bmp': ['image/bmp'],
  'image/x-ms-bmp': ['image/bmp'],
};

// ISO base-media major brands. mif1 / msf1 are the generic HEIF brands and are
// also what some AVIF writers use.
export const HEIC_MAJOR_BRANDS = new Set([
  'heic',
  'heix',
  'heim',
  'heis',
  'hevc',
  'hevx',
  'hevm',
  'hevs',
]);
export const HEIF_GENERIC_MAJOR_BRANDS = new Set(['mif1', 'msf1']);
export const AVIF_MAJOR_BRANDS = new Set(['avif', 'avis']);

export const TIFF_LITTLE_ENDIAN_SIGNATURE = Buffer.from([0x49, 0x49, 0x2a, 0x00]);
export const TIFF_BIG_ENDIAN_SIGNATURE = Buffer.from([0x4d, 0x4d, 0x00, 0x2a]);
export const BMP_SIGNATURE = Buffer.from('BM');

/** What a browser sends for an extension its OS has no type for. */
export const UNLABELLED_UPLOAD_MIME_TYPE = 'application/octet-stream';

/**
 * Detected types an octet-stream upload is re-labelled as, so it reaches the
 * validator, the converter and the extractor as the media it is.
 */
export const RELABELLABLE_MEDIA_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/heic',
  'image/heif',
  'image/avif',
  'image/tiff',
  'image/bmp',
  'video/x-matroska',
  // Any OS without the matching app sends these as octet-stream, and each would be decoded as text.
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/epub+zip',
  'application/vnd.apache.parquet',
]);

/** A Parquet file starts and ends with these four bytes; an encrypted one says PARE and is refused. */
export const PARQUET_MAGIC = Buffer.from('PAR1');

// invariant(wire): a binary STL is an 80-byte header, a 32-bit triangle count, then 50 bytes a triangle.
export const STL_HEADER_BYTES = 80;
export const STL_COUNT_BYTES = 4;
// invariant(wire): twelve 32-bit floats and a 16-bit attribute
export const STL_TRIANGLE_BYTES = 50;
/** What the first lines of a text STL hold. */
export const STL_TEXT_START = /^\s*solid\b/u;
export const STL_TEXT_FACET = /\bfacet\s+normal\b/u;

/** How a text format that names itself must begin (after a byte order mark and blank lines). */
export const TEXT_FORMAT_START: ReadonlyMap<string, RegExp> = new Map([
  ['text/calendar', /^BEGIN:VCALENDAR/iu],
  ['text/vcard', /^BEGIN:VCARD/iu],
  ['text/vtt', /^WEBVTT/u],
  ['application/x-subrip', /^\d+[ \t]*\r?\n\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}[ \t]*-->/u],
  ['application/x-ipynb+json', /^\{/u],
]);
/** Enough for the marker behind any blank lines a writer leaves. */
export const TEXT_FORMAT_HEAD_BYTES = 4096;

export const EBML_HEADER = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
export const MATROSKA_DOCTYPE = Buffer.from('matroska');
export const WEBM_DOCTYPE = Buffer.from('webm');
export const EBML_DOCTYPE_SCAN_BYTES = 4096;

// Raw HEVC (Annex B) starts with a 3 or 4 byte start code, then a VPS (32),
// SPS (33) or PPS (34) NAL unit: the type is bits 1-6 of the first NAL byte.
export const ANNEX_B_START_CODE_SHORT = Buffer.from([0x00, 0x00, 0x01]);
export const ANNEX_B_START_CODE_LONG = Buffer.from([0x00, 0x00, 0x00, 0x01]);
export const HEVC_PARAMETER_SET_NAL_TYPES = new Set([32, 33, 34]);
export const HEVC_NAL_TYPE_SHIFT = 1;
export const HEVC_NAL_TYPE_MASK = 0x3f;

// B6a — audio container detection.
//
// MIME_TO_MAGIC_BYTES above can only express "these exact bytes at offset 0",
// so it cannot carry an audio signature: WAV is 'RIFF' at 0 AND 'WAVE' at 8
// (offset-0 'RIFF' alone would also accept a WebP), M4A is 'ftyp' at offset 4
// followed by a brand from a set, and MP3 is either 'ID3' or one of several
// frame-sync byte pairs. Audio therefore uses the same container-detection
// mechanism video already uses: detect what the bytes really are, then check
// the declared MIME is allowed to be that.
export const AUDIO_MIME_DETECTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'audio/webm': ['audio/webm'],
  'audio/ogg': ['audio/ogg'],
  'audio/opus': ['audio/ogg'],
  'audio/mpeg': ['audio/mpeg'],
  'audio/mp4': ['audio/mp4'],
  'audio/x-m4a': ['audio/mp4'],
  'audio/wav': ['audio/wav'],
  'audio/x-wav': ['audio/wav'],
  'audio/flac': ['audio/flac'],
  // An .aac in the wild is ADTS, but encoders also ship it with an ID3 tag,
  // which is indistinguishable from an MP3 header at the byte level.
  'audio/aac': ['audio/aac', 'audio/mpeg'],
};

// ISO base-media brands that mean "audio-only MP4". Same container family as
// MP4_MAJOR_BRANDS below, so an M4A declared as audio/mp4 is checked the same
// way a video/mp4 is — 'ftyp' at offset 4, brand at offset 8.
export const M4A_MAJOR_BRANDS = new Set(['m4a ', 'm4b ', 'mp41', 'mp42', 'isom', 'iso2', 'dash']);

// MP3 frame-sync pairs (MPEG-1/2 Layer III) accepted at offset 0 when the file
// carries no ID3 tag.
export const MP3_FRAME_SYNC_SECOND_BYTES = new Set([0xfb, 0xf3, 0xf2]);

// AAC ADTS sync words at offset 0: 0xFFF1 (MPEG-4) and 0xFFF9 (MPEG-2).
export const AAC_ADTS_SECOND_BYTES = new Set([0xf1, 0xf9]);

export const MP4_MAJOR_BRANDS = new Set([
  '3g2a',
  '3g2b',
  '3g2c',
  '3ge6',
  '3ge7',
  '3gg6',
  '3gp1',
  '3gp2',
  '3gp3',
  '3gp4',
  '3gp5',
  '3gp6',
  '3gp7',
  'avc1',
  'dash',
  'f4v ',
  'iso2',
  'iso3',
  'iso4',
  'iso5',
  'iso6',
  'isom',
  'm4v ',
  'mp41',
  'mp42',
  'msnv',
]);

// Recording containers the STREAM scan takes and an upload does not (ADR-262 addendum, 2026-12-03): MPEG
// transport stream, FLV, AC-3, MPEG audio frames the upload check does not list, and an ISO base media file that
// opens with an atom other than ftyp. Used only by `validateMediaClassHead`; adding them to the upload detectors
// would widen what an upload accepts. They follow what live-service's `liveMediaSniff` takes
// (tools/__tests__/live-sniff-stream-agree.test.mjs).

/** A transport stream packet begins with this byte. */
export const TS_SYNC_BYTE = 0x47;
/** Packet length and the offset of the first sync byte: plain TS, M2TS (4-byte timecode first), TS with FEC. */
export const TS_PACKET_LAYOUTS: readonly { packetBytes: number; firstSync: number }[] = [
  { packetBytes: 188, firstSync: 0 },
  { packetBytes: 192, firstSync: 4 },
  { packetBytes: 204, firstSync: 0 },
];
/** Consecutive packets that must be there: one or two 0x47 bytes happen by chance. */
export const TS_REQUIRED_PACKETS = 5;
/** adaptation_field_control, bits 4-5 of a packet's fourth byte: 00 is reserved. */
export const TS_ADAPTATION_CONTROL_MASK = 0x30;

/** 'FLV' and version 1. */
export const FLV_SIGNATURE = Buffer.from([0x46, 0x4c, 0x56, 0x01]);
export const FLV_HEADER_BYTES = 9;
/** Only the audio (0x04) and video (0x01) bits of the flags byte may be set. */
export const FLV_RESERVED_FLAGS_MASK = 0xfa;

/** First atoms of a file without ftyp: old QuickTime, or an MP4 fragment (styp, moof, sidx). */
export const ISO_BMFF_FIRST_ATOMS: ReadonlySet<string> = new Set([
  'moov',
  'mdat',
  'free',
  'skip',
  'wide',
  'pnot',
  'junk',
  'styp',
  'moof',
  'sidx',
]);
export const ATOM_HEADER_BYTES = 8;
/** Size field 1: the real size is the 64-bit number after the type. */
export const ATOM_EXTENDED_SIZE_MARK = 1;
export const ATOM_EXTENDED_HEADER_BYTES = 16;

/** AC-3 and E-AC-3 sync word. Both put the bitstream id in the top five bits of byte 5. */
export const AC3_SYNC_WORD = 0x0b77;
export const AC3_HEADER_BYTES = 6;
/** AC-3 bitstream ids end at 10; E-AC-3 are 11 to 16. */
export const AC3_MAX_BSID = 10;
export const EAC3_MAX_BSID = 16;
/** AC-3 frame size codes run 0 to 37. */
export const AC3_MAX_FRAME_SIZE_CODE = 37;
/** The reserved value of a two-bit AC-3 sample rate code or E-AC-3 stream type. */
export const AC3_RESERVED_CODE = 3;

/** MPEG audio: version 01 is reserved, bit rate index 15 and sample rate index 3 are invalid. */
export const MPEG_RESERVED_VERSION = 1;
export const MPEG_BAD_BITRATE_INDEX = 15;
export const MPEG_BAD_SAMPLE_RATE_INDEX = 3;
/**
 * Layer III and layer II as the header writes them. Layer I (11) is left out: no recording uses it, and the byte
 * order mark of a UTF-16 text file reads as one.
 */
export const MPEG_STREAM_LAYERS: ReadonlySet<number> = new Set([1, 2]);
/** ADTS: twelve sync bits and layer 00. Its sample rate index ends at 12. */
export const ADTS_SYNC_MASK = 0xf6;
export const ADTS_SYNC_VALUE = 0xf0;
export const ADTS_SAMPLE_RATE_COUNT = 13;
