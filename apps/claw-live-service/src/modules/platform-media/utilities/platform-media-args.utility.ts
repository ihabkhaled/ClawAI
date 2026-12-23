// Argument lists only, never a shell. Every value is a number this code checked or a path it built.

import { highlightFfmpegInput } from '../../highlights/media/utilities/highlight-ffmpeg-args.utility';
import { PLATFORM_MEDIA_INPUT_FORMATS } from '../constants/platform-media.constants';
import { PlatformMediaFormat } from '../enums/platform-media-format.enum';
import type { MediaLinkProvenance } from '../../media-links/types/media-link.types';

export function platformMediaProbeArgs(path: string): string[] {
  return [
    '-v',
    'error',
    '-show_entries',
    'format=duration:stream=codec_type:stream_disposition=attached_pic',
    '-of',
    'json',
    ...highlightFfmpegInput(path, [], PLATFORM_MEDIA_INPUT_FORMATS),
  ];
}

function codecArgs(format: PlatformMediaFormat, maxHeight: number): string[] {
  // Even, or libx264 refuses the picture: an admin may set 721.
  const height = String(Math.floor(maxHeight / 2) * 2);
  switch (format) {
    case PlatformMediaFormat.MP3:
      return ['-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3'];
    case PlatformMediaFormat.M4A:
      return ['-map', '0:a:0', '-vn', '-c:a', 'aac', '-b:a', '128k', '-f', 'ipod'];
    case PlatformMediaFormat.MP4:
      return [
        '-map',
        '0:V:0',
        '-map',
        '0:a:0?',
        '-vf',
        // Never taller than the limit, never enlarged, both sides even (yuv420p).
        `scale=-2:min(${height}\\,trunc(ih/2)*2)`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '28',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
      ];
  }
}

/**
 * The stranger's tags (title, location, device) are dropped; the provenance tag is written instead
 * and travels with the file and with what is converted from it.
 */
export function platformMediaConvertArgs(request: {
  input: string;
  output: string;
  format: PlatformMediaFormat;
  maxHeight: number;
  provenance: MediaLinkProvenance;
}): string[] {
  const { platform, sourceHash } = request.provenance;
  return [
    '-nostdin',
    '-v',
    'error',
    ...highlightFfmpegInput(request.input, [], PLATFORM_MEDIA_INPUT_FORMATS),
    '-threads',
    '1',
    '-sn',
    '-dn',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-metadata',
    `comment=claw:origin=platform;platform=${platform};source=${sourceHash}`,
    ...codecArgs(request.format, request.maxHeight),
    '-y',
    request.output,
  ];
}
