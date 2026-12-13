import type { HighlightSheetLayout } from '../../contracts/types/highlight-media.types';

/** Every ffmpeg and ffprobe input may open local files only. */
export const HIGHLIGHT_FFMPEG_PROTOCOLS = 'file';
/**
 * The containers a source or an extracted track may really be. A playlist or concat file renamed to
 * `.mp4` is refused instead of followed.
 */
export const HIGHLIGHT_FFMPEG_FORMATS = 'mov,matroska,webm,mpegts,flv,wav';
/** An uploaded video is only MP4/MOV or Matroska/WebM (the upload check refuses the rest): its probe loads no other parser. */
export const HIGHLIGHT_UPLOAD_FFMPEG_FORMATS = 'mov,matroska,webm';

export const HIGHLIGHT_FFMPEG_GLOBAL_ARGS: readonly string[] = [
  '-nostdin',
  '-hide_banner',
  '-nostats',
];

export const HIGHLIGHT_FFMPEG_DEFAULT_THREADS = 2;

export const HIGHLIGHT_FFPROBE_TIMEOUT_MS = 60_000;
export const HIGHLIGHT_FFPROBE_MAX_OUTPUT_BYTES = 256 * 1024;
export const HIGHLIGHT_FFPROBE_ENTRIES =
  'format=duration,format_name:stream=codec_type,codec_name,width,height,avg_frame_rate,duration:stream_tags=DURATION:stream_disposition=attached_pic:stream_side_data=rotation';

/** A source with more streams or more pixels than this is refused (a decoder bomb). */
export const HIGHLIGHT_MAX_STREAMS = 32;
export const HIGHLIGHT_MAX_PIXELS = 4096 * 2304;
export const HIGHLIGHT_MAX_FRAMES_PER_SECOND = 130;

export const HIGHLIGHT_AUDIO_SAMPLE_RATE = 16_000;
export const HIGHLIGHT_AUDIO_TIMEOUT_MS = 30 * 60_000;
/** 6 hours of 16 kHz mono PCM, with room to spare. */
export const HIGHLIGHT_AUDIO_MAX_BYTES = 800 * 1024 * 1024;

export const HIGHLIGHT_MAX_FRAMES_PER_CALL = 600;
export const HIGHLIGHT_FRAME_MIN_WIDTH = 16;
export const HIGHLIGHT_FRAME_MAX_WIDTH = 1920;
export const HIGHLIGHT_FRAME_TIMEOUT_MS = 60_000;
export const HIGHLIGHT_JPEG_QUALITY = 4;

/**
 * The sweep sheets: two frames a second (it was one until 2026-12-13, ADR-237 amendment), 4x4 cells of
 * 320x180, so one sheet covers 8 s of source and OBSERVE shows the model twice as many frames (03-vision.md).
 */
export const HIGHLIGHT_SWEEP_SHEET_LAYOUT: HighlightSheetLayout = {
  fps: 2,
  columns: 4,
  rows: 4,
  cellWidth: 320,
  cellHeight: 180,
};
// invariant(provider-limit): the slowest rate the sheet tool accepts; the close look needs 8 frames over a 180 s clip (0.044).
export const HIGHLIGHT_SHEET_MIN_FPS = 0.04;
export const HIGHLIGHT_SHEET_MAX_FPS = 10;
export const HIGHLIGHT_SHEET_MAX_GRID = 8;
export const HIGHLIGHT_SHEET_MIN_CELL = 64;
export const HIGHLIGHT_SHEET_MAX_CELL = 1280;
export const HIGHLIGHT_SHEET_MAX_COUNT = 2000;
export const HIGHLIGHT_SHEET_NAME_PREFIX = 'sheet-';
export const HIGHLIGHT_SHEET_INDEX_DIGITS = 5;

/** A decode runs at least this long, else this many times the length of its range. */
export const HIGHLIGHT_DECODE_MIN_TIMEOUT_MS = 10 * 60_000;
export const HIGHLIGHT_DECODE_TIMEOUT_FACTOR = 4;
export const HIGHLIGHT_DECODE_STALL_MS = 180_000;
export const HIGHLIGHT_DECODE_MAX_OUTPUT_BYTES = 64 * 1024;
