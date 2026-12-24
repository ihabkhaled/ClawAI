import path from 'node:path';

import type { FileJob } from '@claw/shared-types';

import {
  DECODER_NOT_OPENED,
  MEDIA_MAX_TRACKS,
  NO_SUCH_TRACK,
  SOUND_UNREADABLE_NOTE,
  TRACK_LEFT_OUT_NOTE,
  UNLISTED_CODEC,
} from '../constants/media.constants';
import { ToolStatus } from '../enums/tool-status.enum';
import type { ProbedTracks, ReadableCopy, TrackKind } from '../types/media.types';
import { ffmpegInput, runFfmpeg } from './ffmpeg.utility';

function letterOf(kind: TrackKind): string {
  return kind === 'video' ? 'v' : 'a';
}

/**
 * Opens each track of one kind by itself, decoding one frame, so that a decoder outside the allow-list
 * stops only its own track. ffprobe cannot do this: it opens every decoder and gives up on the first.
 */
async function probeTracks(job: FileJob, filePath: string, kind: TrackKind): Promise<ProbedTracks> {
  const found: ProbedTracks = { readable: [], unreadable: 0, failed: null };
  const letter = letterOf(kind);
  for (let track = 0; track < MEDIA_MAX_TRACKS; track += 1) {
    const result = await runFfmpeg(job, [
      '-threads',
      '1',
      ...ffmpegInput(filePath),
      '-map',
      `0:${letter}:${String(track)}`,
      `-frames:${letter}`,
      '1',
      '-f',
      'null',
      '-',
    ]);
    if (result.status === ToolStatus.OK) {
      found.readable.push(track);
    } else if (NO_SUCH_TRACK.test(result.stderr)) {
      break;
    } else if (UNLISTED_CODEC.test(result.stderr) || DECODER_NOT_OPENED.test(result.stderr)) {
      found.unreadable += 1;
    } else {
      found.failed = result;
      break;
    }
  }
  return found;
}

/**
 * A file with a track the worker will not open (DTS or TrueHD sound, an odd subtitle) is not refused for
 * that. Its readable tracks are copied, without decoding, into a Matroska file next to the original, and
 * the caller works on the copy. `wants` is the kind of track the job cannot do without. The notes say
 * what was left out, as `FileJobInfo.notes` codes.
 */
export async function readableCopy(
  job: FileJob,
  filePath: string,
  index: number,
  wants: TrackKind,
): Promise<ReadableCopy> {
  const video: ProbedTracks =
    wants === 'video'
      ? await probeTracks(job, filePath, 'video')
      : { readable: [], unreadable: 0, failed: null };
  const audio = await probeTracks(job, filePath, 'audio');
  const failed = video.failed ?? audio.failed;
  if (failed !== null) {
    return { ok: false, reason: 'tool', result: failed };
  }
  if ((wants === 'video' ? video : audio).readable.length === 0) {
    return { ok: false, reason: 'nothing' };
  }
  const keep = [
    ...(wants === 'video' ? video.readable.map((track) => `0:v:${String(track)}`) : []),
    ...audio.readable.map((track) => `0:a:${String(track)}`),
  ];
  const target = path.join(job.scratchDir, `readable-${String(index)}.mkv`);
  const result = await runFfmpeg(job, [
    '-y',
    ...ffmpegInput(filePath),
    ...keep.flatMap((map) => ['-map', map]),
    ...['-c', 'copy', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1'],
    ...['-f', 'matroska', `file:${target}`],
  ]);
  if (result.status !== ToolStatus.OK) {
    return { ok: false, reason: 'tool', result };
  }
  const soundLost = audio.readable.length === 0 && audio.unreadable > 0;
  const picturesLost = wants === 'video' && video.unreadable > 0;
  const notes = soundLost
    ? [SOUND_UNREADABLE_NOTE, ...(picturesLost ? [TRACK_LEFT_OUT_NOTE] : [])]
    : [TRACK_LEFT_OUT_NOTE];
  return { ok: true, path: target, notes };
}
