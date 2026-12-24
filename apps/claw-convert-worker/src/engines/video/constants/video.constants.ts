import { FileFormat, FileOpType, FileQuality } from '@claw/shared-types';

export const VIDEO_INPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP4,
  FileFormat.MOV,
  FileFormat.MKV,
  FileFormat.WEBM,
  FileFormat.GIF,
  // Old clips are read only: nothing here writes them.
  FileFormat.AVI,
  FileFormat.MPG,
  FileFormat.OGV,
]);

/** Still pictures of a slideshow, each read by exactly this demuxer. */
export const IMAGE_DEMUXERS: ReadonlyMap<FileFormat, string> = new Map([
  [FileFormat.PNG, 'png_pipe'],
  [FileFormat.JPG, 'jpeg_pipe'],
  [FileFormat.WEBP, 'webp_pipe'],
]);

export const SUBTITLE_FORMATS: ReadonlySet<FileFormat> = new Set([FileFormat.SRT, FileFormat.VTT]);

export const CONTAINER_OUTPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP4,
  FileFormat.MOV,
  FileFormat.MKV,
  FileFormat.WEBM,
]);

export const FRAME_OUTPUTS: ReadonlySet<FileFormat> = new Set([FileFormat.PNG, FileFormat.JPG]);

export const AUDIO_CODEC_ARGS: ReadonlyMap<FileFormat, readonly string[]> = new Map([
  [FileFormat.MP3, ['-c:a', 'libmp3lame', '-q:a', '2']],
  [FileFormat.WAV, ['-c:a', 'pcm_s16le']],
  [FileFormat.M4A, ['-c:a', 'aac', '-b:a', '160k']],
  [FileFormat.OGG, ['-c:a', 'libvorbis', '-q:a', '5']],
  [FileFormat.OPUS, ['-c:a', 'libopus', '-b:a', '128k']],
  [FileFormat.FLAC, ['-c:a', 'flac']],
]);

/** ffmpeg muxer per output. Nothing outside this table is ever written by name. */
export const MUXERS: ReadonlyMap<FileFormat, string> = new Map([
  [FileFormat.MP4, 'mp4'],
  [FileFormat.MOV, 'mov'],
  [FileFormat.MKV, 'matroska'],
  [FileFormat.WEBM, 'webm'],
  [FileFormat.GIF, 'gif'],
  [FileFormat.MP3, 'mp3'],
  [FileFormat.WAV, 'wav'],
  [FileFormat.M4A, 'ipod'],
  [FileFormat.OGG, 'ogg'],
  [FileFormat.OPUS, 'opus'],
  [FileFormat.FLAC, 'flac'],
]);

/** What ffprobe's `format_name` must contain for a file of this format. */
export const PROBE_FORMAT_NAMES: ReadonlyMap<FileFormat, string> = new Map([
  [FileFormat.MP4, 'mp4'],
  [FileFormat.MOV, 'mov'],
  [FileFormat.MKV, 'matroska'],
  [FileFormat.WEBM, 'webm'],
  [FileFormat.AVI, 'avi'],
  // `mpeg` (program stream), `mpegts` (transport stream) and `mpegvideo` (bare video) all contain it.
  [FileFormat.MPG, 'mpeg'],
  [FileFormat.OGV, 'ogg'],
  [FileFormat.GIF, 'gif'],
  [FileFormat.MP3, 'mp3'],
  [FileFormat.WAV, 'wav'],
  [FileFormat.M4A, 'm4a'],
  [FileFormat.OGG, 'ogg'],
  [FileFormat.OPUS, 'ogg'],
  [FileFormat.FLAC, 'flac'],
  [FileFormat.PNG, 'png'],
  [FileFormat.JPG, 'jpeg'],
  [FileFormat.WEBP, 'webp'],
]);

export const TEXT_SUBTITLE_CODECS: ReadonlySet<string> = new Set([
  'subrip',
  'srt',
  'ass',
  'ssa',
  'mov_text',
  'webvtt',
  'text',
]);

/** Markup and ASS override blocks. A `<` with no `>` behind it, as in `I <3 you`, is a word. */
export const SUBTITLE_MARKUP = /<\/?(?:[a-z]|\d\d:)[^<>]*>|\{\\[^{}]*\}/giu;
/** The character names WebVTT needs, because it reads `&` and `<` as markup. */
export const VTT_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&nbsp;', ' '],
  ['&lrm;', '\u200E'],
  ['&rlm;', '\u200F'],
  ['&amp;', '&'],
]);

/** Video and audio codecs a container takes without re-encoding. */
export const COPY_CODECS: ReadonlyMap<
  FileFormat,
  { video: ReadonlySet<string>; audio: ReadonlySet<string> }
> = new Map([
  [FileFormat.MP4, { video: new Set(['h264']), audio: new Set(['aac', 'mp3']) }],
  [FileFormat.MOV, { video: new Set(['h264']), audio: new Set(['aac', 'mp3']) }],
  [FileFormat.MKV, { video: new Set(['h264', 'vp9']), audio: new Set(['aac', 'mp3', 'opus']) }],
  [FileFormat.WEBM, { video: new Set(['vp8', 'vp9', 'av1']), audio: new Set(['opus', 'vorbis']) }],
]);

/** Constant rate factor per asked quality: higher is smaller. */
export const H264_CRF: ReadonlyMap<FileQuality, number> = new Map([
  [FileQuality.LOW, 32],
  [FileQuality.MEDIUM, 28],
  [FileQuality.HIGH, 23],
]);
export const VP9_CRF: ReadonlyMap<FileQuality, number> = new Map([
  [FileQuality.LOW, 44],
  [FileQuality.MEDIUM, 38],
  [FileQuality.HIGH, 32],
]);

export const ALLOWED_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.TRIM,
  FileOpType.SPLIT,
  FileOpType.MERGE,
  FileOpType.RESIZE,
  FileOpType.CROP,
  FileOpType.ROTATE,
  FileOpType.MUTE,
  FileOpType.SPEED,
  FileOpType.VOLUME,
  FileOpType.COMPRESS,
  FileOpType.FRAMES,
  FileOpType.METADATA,
]);

export const TRANSPOSE: ReadonlyMap<90 | 180 | 270, string> = new Map([
  [90, 'transpose=1'],
  [180, 'hflip,vflip'],
  [270, 'transpose=2'],
]);

/** Transfer curves of HDR10 and of HLG, which phones record. */
export const HDR_TRANSFERS: ReadonlySet<string> = new Set(['smpte2084', 'arib-std-b67']);

/** Containers of the MP4 family: index first, and room for a phone's own tags. */
export const MP4_FAMILY: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP4,
  FileFormat.MOV,
  FileFormat.M4A,
]);

// invariant(wire): the reference white of HDR video, in candelas per square metre (ITU-R BT.2408)
export const HDR_REFERENCE_WHITE = 203;
// invariant(wire): the only channel layouts the Opus encoder takes
export const OPUS_LAYOUTS = '7.1|5.1|stereo|mono';
// invariant(unit): alpha of a pixel nothing shows through
export const OPAQUE = 255;
// invariant(math): a seek this much before a picture's own time never skips it by rounding
export const SEEK_MARGIN_SEC = 0.002;
// invariant(security): a small thread count keeps a job inside its memory cap
export const FFMPEG_THREADS = '2';
// invariant(security): no single ffmpeg allocation above this
export const FFMPEG_MAX_ALLOC = '268435456';
// invariant(security): a stream may change its picture size after the header was checked, so ffmpeg
// itself holds the pixel limit; decoders store whole blocks, which need this much more room
export const DECODED_PIXELS_SLACK = 1.1;
export const TOO_MANY_PIXELS = /Picture size (\d+)x(\d+) exceeds specified max pixel count/u;
// invariant(security): no real clip has more streams
export const MAX_STREAMS = 32;
// invariant(math): 16:9 gives the long side of an "Np" picture
export const LONG_SIDE_RATIO = 16 / 9;
// invariant(math): what a cut leaves of a subtitle line below this cannot be read
export const MIN_CUT_CUE_MS = 100;
// invariant(math): output length may differ from the asked one by codec padding
export const DURATION_TOLERANCE_SEC = 1;
// invariant(math): frames per second of joined and slideshow videos
export const JOIN_FPS = 30;
// invariant(math): speed settings are written in percent
export const PERCENT = 100;
// invariant(math): atempo takes 0.5 as its smallest step
export const MIN_ATEMPO = 0.5;
// invariant(math): louder or quieter than this is silence or clipping
export const MAX_GAIN_DB = 30;
// invariant(math): share of a size target left for the streams after container overhead
export const MUXING_SHARE = 0.92;
// invariant(math): audio bit rate inside a compressed video, kbit/s
export const COMPRESS_AUDIO_KBPS = 64;
// invariant(math): below these video bit rates the picture is scaled down to stay watchable
export const SCALE_480_BELOW_KBPS = 600;
export const SCALE_360_BELOW_KBPS = 300;
// invariant(math): "make it smaller" without a number aims here when quality alone did not do it
export const SMALLER_SHARE = 0.7;
// invariant(math): second compression attempt aims this much lower
export const RETRY_SHARE = 0.85;
