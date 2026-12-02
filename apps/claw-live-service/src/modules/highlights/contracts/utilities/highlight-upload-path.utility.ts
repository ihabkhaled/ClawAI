// Where an uploaded video lives (ADR-254). Pure: nothing here touches the disk. The API container
// (which writes) and the worker (which reads) both build the path from the same two pieces.

import { join } from 'node:path';

import {
  HIGHLIGHT_PATH_ID_PATTERN,
  HIGHLIGHT_UPLOAD_DIRECTORY,
  HIGHLIGHT_UPLOAD_PART_FILE,
  HIGHLIGHT_UPLOAD_SOURCE_FILE,
} from '../constants/highlight-storage.constants';

export function isHighlightUploadId(value: string): boolean {
  return HIGHLIGHT_PATH_ID_PATTERN.test(value);
}

/** `<root>/uploads`. */
export function highlightUploadsRoot(root: string): string {
  return join(root, HIGHLIGHT_UPLOAD_DIRECTORY);
}

/** `<root>/uploads/<id>`; null for an id that is not one path segment. */
export function highlightUploadDirectory(root: string, uploadId: string): string | null {
  return isHighlightUploadId(uploadId) ? join(root, HIGHLIGHT_UPLOAD_DIRECTORY, uploadId) : null;
}

/** The file being received. */
export function highlightUploadPartPath(root: string, uploadId: string): string | null {
  const directory = highlightUploadDirectory(root, uploadId);
  return directory === null ? null : join(directory, HIGHLIGHT_UPLOAD_PART_FILE);
}

/** The finished file: the one the job's worker reads. */
export function highlightUploadSourcePath(root: string, uploadId: string): string | null {
  const directory = highlightUploadDirectory(root, uploadId);
  return directory === null ? null : join(directory, HIGHLIGHT_UPLOAD_SOURCE_FILE);
}

/**
 * The extension the job's work file gets, from what the container really is (ffprobe's
 * `format_name`), never from what the user's file was called.
 */
export function highlightUploadWorkExtension(formatName: string | null | undefined): string {
  const names = (formatName ?? '').split(',').map((part) => part.trim());
  if (names.includes('webm')) return 'webm';
  if (names.includes('matroska')) return 'mkv';
  return 'mp4';
}
