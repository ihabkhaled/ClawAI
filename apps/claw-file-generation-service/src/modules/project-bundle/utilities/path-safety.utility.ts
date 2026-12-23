import {
  PATH_SEGMENT_MAX_BYTES,
  UNSAFE_PATH_CHARS,
  WINDOWS_DEVICE_NAME,
} from '../constants/project-bundle.constants';
import { ProjectIssueKind } from '../enums/project.enum';
import type { ProjectIssue, ProjectLimits } from '../types/project.types';

/** Why a path cannot go in the archive, or null. A refused path is never renamed. */
export function pathProblem(path: string, limits: ProjectLimits): string | null {
  if (path !== path.normalize('NFC')) {
    return 'not NFC';
  }
  if (path.length > limits.maxPathLength) {
    return 'too long';
  }
  if (path.startsWith('/') || UNSAFE_PATH_CHARS.test(path)) {
    return 'absolute or forbidden character';
  }
  const segments = path.split('/');
  if (segments.length - 1 > limits.maxDepth) {
    return 'too deep';
  }
  return segments.some(isBadSegment) ? 'forbidden segment' : null;
}

function isBadSegment(segment: string): boolean {
  return (
    segment === '' ||
    segment === '.' ||
    segment === '..' ||
    segment.toLowerCase() === '.git' ||
    segment.startsWith(' ') ||
    segment.endsWith(' ') ||
    segment.endsWith('.') ||
    WINDOWS_DEVICE_NAME.test(segment) ||
    Buffer.byteLength(segment, 'utf8') > PATH_SEGMENT_MAX_BYTES
  );
}

/** Unsafe paths, case-insensitive duplicates, and a file where a folder must be. */
export function pathIssues(paths: readonly string[], limits: ProjectLimits): ProjectIssue[] {
  const issues: ProjectIssue[] = [];
  const seen = new Set<string>();
  const folders = new Set<string>();
  for (const path of paths) {
    const segments = path.toLowerCase().split('/');
    for (let depth = 1; depth < segments.length; depth += 1) {
      folders.add(segments.slice(0, depth).join('/'));
    }
  }
  for (const path of paths) {
    const key = path.toLowerCase();
    const problem =
      pathProblem(path, limits) ??
      (seen.has(key) ? 'duplicate' : null) ??
      (folders.has(key) ? 'file and folder clash' : null);
    seen.add(key);
    if (problem !== null) {
      issues.push({ kind: ProjectIssueKind.BAD_PATH, path, detail: problem });
    }
  }
  return issues;
}

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function extensionOf(path: string): string {
  const name = fileName(path).toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1);
}
