export const HIGHLIGHT_FFMPEG_BINARY = 'ffmpeg';
/** ffmpeg writes files here, not to stdout; anything large on stdout is a fault. */
export const HIGHLIGHT_FFMPEG_MAX_STDOUT_BYTES = 64 * 1024;

export const HIGHLIGHT_FFMPEG_BASE_ARGS: readonly string[] = [
  '-hide_banner',
  '-nostdin',
  '-nostats',
];

/**
 * Placed before every `-i` of a file that came from outside. ffmpeg may then open local files only,
 * and only real media containers: a playlist or concat script renamed to look like a video is
 * refused, so a source can never make it read another file or fetch a URL.
 */
export const HIGHLIGHT_FFMPEG_INPUT_GUARD: readonly string[] = [
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'mov,matroska,webm,mpegts,flv',
];

/** The silent track of a source without audio. */
export const HIGHLIGHT_FFMPEG_SILENCE_SOURCE = 'anullsrc=channel_layout=stereo:sample_rate=48000';

/** One `-progress` line: how far into the output the encoder is, in microseconds. */
export const HIGHLIGHT_FFMPEG_PROGRESS_PATTERN = /^out_time_us=(\d{1,15})$/u;

/**
 * A path that goes inside the filter graph: absolute, and nothing the filter syntax gives a meaning
 * to. Production paths are the volume root, fixed names and validated ids. The drive letter and `~`
 * only occur on a Windows developer machine.
 */
export const HIGHLIGHT_FFMPEG_GRAPH_PATH_PATTERN = /^(?:[A-Za-z]:)?\/[\w./~-]{1,1000}$/u;

/** EBU R128 target. -14 LUFS is the common platform level. */
export const HIGHLIGHT_LOUDNESS_TARGET = 'I=-14:TP=-1.5:LRA=11';
/** The range ffmpeg accepts for each measured value of the second pass. */
export const HIGHLIGHT_LOUDNESS_LIMITS = {
  integrated: { min: -99, max: 0 },
  truePeak: { min: -99, max: 99 },
  range: { min: 0, max: 99 },
  threshold: { min: -99, max: 0 },
  offset: { min: -99, max: 99 },
} as const;
/** loudnorm prints its JSON last; only this much of the end of stderr is read. */
export const HIGHLIGHT_LOUDNESS_TAIL_CHARS = 2048;

export const HIGHLIGHT_VIDEO_CODEC_ARGS: readonly string[] = [
  ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21'],
  ...['-profile:v', 'high', '-pix_fmt', 'yuv420p', '-bf', '2', '-flags', '+cgop'],
];
export const HIGHLIGHT_AUDIO_CODEC_ARGS: readonly string[] = [
  ...['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'],
];
/** No subtitles, data streams, chapters or source metadata reach a finished file. */
export const HIGHLIGHT_CLEAN_OUTPUT_ARGS: readonly string[] = [
  ...['-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1'],
];

export const HIGHLIGHT_THUMBNAIL_CANDIDATE_FRAMES = 24;
/** JPEG quality steps (lower is better): the first file under the byte cap is kept. */
export const HIGHLIGHT_THUMBNAIL_QUALITY_STEPS: readonly number[] = [3, 7, 12];
export const HIGHLIGHT_THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;
