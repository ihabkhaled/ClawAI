// Paths are built only from validated ids and fixed names. Pure: nothing here touches the disk.

import { join, resolve, sep } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import type { HighlightAssetKind } from '../../../../generated/prisma';
import {
  HIGHLIGHT_CLIPS_DIRECTORY,
  HIGHLIGHT_PARTIAL_FILE_MARKER,
  HIGHLIGHT_PATH_ID_PATTERN,
  HIGHLIGHT_WORK_DIRECTORY,
} from '../../contracts/constants/highlight-storage.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_CLIP_AREA_KINDS,
  HIGHLIGHT_FILE_NAME_PATTERN,
  HIGHLIGHT_PATH_SEGMENT_PATTERN,
  HIGHLIGHT_RELATIVE_PATH_MAX_CHARS,
  HIGHLIGHT_RELATIVE_PATH_MAX_SEGMENTS,
} from '../constants/highlight-media.constants';

function refused(): HighlightError {
  return new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
}

export function isHighlightPathId(id: string): boolean {
  return HIGHLIGHT_PATH_ID_PATTERN.test(id);
}

/** `root/<area>/<jobId>`. Throws on an id that is not a path segment. */
export function highlightJobAreaPath(root: string, area: string, jobId: string): string {
  if (!isHighlightPathId(jobId)) throw refused();
  return join(root, area, jobId);
}

/** `<name>` or, with a generation, the partial `<name>.part-<generation>`. */
export function highlightPartialPath(finalPath: string, generation: number): string {
  if (!Number.isSafeInteger(generation) || generation < 0) throw refused();
  return `${finalPath}${HIGHLIGHT_PARTIAL_FILE_MARKER}${String(generation)}`;
}

/** A fixed file name inside the job's work directory; throws on any other name. */
export function highlightWorkFilePath(
  root: string,
  jobId: string,
  name: string,
  generation?: number,
): string {
  if (!HIGHLIGHT_FILE_NAME_PATTERN.test(name)) throw refused();
  const finalPath = join(highlightJobAreaPath(root, HIGHLIGHT_WORK_DIRECTORY, jobId), name);
  return generation === undefined ? finalPath : highlightPartialPath(finalPath, generation);
}

/** `path` resolved, only when it lies strictly inside `root`. */
export function highlightPathInside(root: string, path: string): string {
  const full = resolve(path);
  if (!full.startsWith(`${resolve(root)}${sep}`)) throw refused();
  return full;
}

/** The stored form of a path: relative to the volume root, with `/`. */
export function highlightRelativePath(root: string, path: string): string {
  const full = highlightPathInside(root, path);
  return full
    .slice(resolve(root).length + 1)
    .split(sep)
    .join('/');
}

/** The area an asset kind must live in. */
export function highlightAssetArea(kind: HighlightAssetKind): string {
  return HIGHLIGHT_CLIP_AREA_KINDS.has(kind) ? HIGHLIGHT_CLIPS_DIRECTORY : HIGHLIGHT_WORK_DIRECTORY;
}

/**
 * The absolute path of a stored relative path, only when it is `<area of the kind>/<jobId>/...`
 * built from plain segments. Throws otherwise.
 */
export function highlightAssetPath(
  root: string,
  jobId: string,
  kind: HighlightAssetKind,
  relativePath: string,
): string {
  if (relativePath.length > HIGHLIGHT_RELATIVE_PATH_MAX_CHARS) throw refused();
  const segments = relativePath.split('/');
  const [area, owner, ...rest] = segments;
  const plain =
    segments.length <= HIGHLIGHT_RELATIVE_PATH_MAX_SEGMENTS &&
    rest.length > 0 &&
    rest.every((part) => HIGHLIGHT_PATH_SEGMENT_PATTERN.test(part) && !part.includes('..'));
  if (!plain || area !== highlightAssetArea(kind) || owner !== jobId || !isHighlightPathId(jobId)) {
    throw refused();
  }
  return highlightPathInside(root, join(root, ...segments));
}

/** True for a file-system "no such file or directory". */
export function isMissingPathError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
