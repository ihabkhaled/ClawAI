import {
  FILE_FORMAT_FAMILY,
  FILE_FORMAT_SAME,
  type FileFormat,
  FileInputFamily,
  resolveFileFormat,
} from '@claw/shared-types';

import {
  PLATFORM_MEDIA_MIME,
  PLATFORM_PICTURE_BASE,
  PLATFORM_SOUND_BASE,
} from '../constants/platform-media.constants';
import type { FileRef, FileTurn } from '../types/file-turn.types';
import type {
  PlatformMediaFile,
  PlatformMediaFormat,
  PlatformMediaJob,
} from '../types/platform-media.types';
import { fileTurnText } from './file-turn-reply.utility';

export function platformLinks(turn: FileTurn): FileRef[] {
  return turn.sources.filter((ref) => ref.platform === true);
}

/** The asked types when live-service makes all of them itself and nothing else is asked, else null. */
export function directFormats(turn: FileTurn): PlatformMediaFormat[] | null {
  const { ops, outputFormats } = turn.intent;
  if (ops.length > 0 || turn.sources.some((ref) => ref.platform !== true)) {
    return null;
  }
  const asked = outputFormats.length === 0 ? [FILE_FORMAT_SAME] : outputFormats;
  const formats = asked.map((name) =>
    name === FILE_FORMAT_SAME ? PLATFORM_PICTURE_BASE : resolveFileFormat(name),
  );
  return formats.every((format) => isPlatformFormat(format)) ? [...new Set(formats)] : null;
}

function isPlatformFormat(format: FileFormat | null): format is FileFormat & PlatformMediaFormat {
  return format !== null && PLATFORM_MEDIA_MIME.has(format as PlatformMediaFormat);
}

/** Only sound asked for: only sound is fetched. */
export function baseFormat(turn: FileTurn): PlatformMediaFormat {
  const formats = turn.intent.outputFormats.map((name) => resolveFileFormat(name));
  const isSound =
    formats.length > 0 &&
    formats.every(
      (format) =>
        format !== null && Reflect.get(FILE_FORMAT_FAMILY, format) === FileInputFamily.AUDIO,
    );
  return isSound ? PLATFORM_SOUND_BASE : PLATFORM_PICTURE_BASE;
}

/** The turn as it will be once its links are files, to see what is missing before anything is fetched. */
export function asFetched(turn: FileTurn): FileTurn {
  const format = baseFormat(turn);
  return {
    ...turn,
    sources: turn.sources.map((ref) => (ref.platform === true ? mediaRef(ref, format) : ref)),
  };
}

export function fetchedMediaRef(link: FileRef, file: PlatformMediaFile): FileRef {
  return {
    ...mediaRef(link, file.format),
    fileId: file.fileId,
    sizeBytes: file.bytes,
  };
}

function mediaRef({ handle, origin, name }: FileRef, format: PlatformMediaFormat): FileRef {
  return {
    handle,
    origin,
    name,
    mimeType: PLATFORM_MEDIA_MIME.get(format) ?? '',
    sizeBytes: 0,
    format: format as FileFormat,
  };
}

/** Several links of one site have the same short name, so each is told apart by its address. */
export function jobName({ link, format }: PlatformMediaJob, isOnlyLink: boolean): string {
  return `${format.toUpperCase()} (${isOnlyLink ? link.name : (link.url ?? link.name)})`;
}

/** Kept with the reply, so the same links are not asked about again in this chat. */
export function rightsOf(turn: FileTurn): { rightsFor: string[] } {
  return { rightsFor: platformLinks(turn).flatMap(({ url }) => url ?? []) };
}

export function madeText({ locale }: FileTurn, made: readonly string[]): string {
  const name = made.join(', ');
  return made.length === 1
    ? fileTurnText('done', locale, { name })
    : fileTurnText('doneMany', locale, { count: String(made.length), name });
}
