import {
  DOCUMENT_FENCE_LABEL,
  FENCE_KEEPING_NAME,
  FENCE_LINE,
  FRAME_END_PREFIX,
  FRAME_FILE_PREFIX,
  FRAME_SUFFIX,
} from '../constants/project-bundle.constants';
import type { FramedFiles } from '../types/project.types';
import { fileName } from './path-safety.utility';

/**
 * Reads `<<<CLAW_FILE path>>>` ... `<<<CLAW_END path>>>` blocks. Text outside a block is ignored.
 * A block with no matching end (a cut-off answer) is reported as unclosed and never used.
 * A later closed block replaces an earlier one, so a re-asked file wins. A code fence around a whole
 * file is chat formatting and is removed; a fence that does not wrap it leaves the file unclosed.
 */
export function parseFramedFiles(batches: readonly string[]): FramedFiles {
  const files = new Map<string, string>();
  const unclosed = new Set<string>();
  for (const batch of batches) {
    let path: string | null = null;
    let lines: string[] = [];
    for (const raw of batch.split('\n')) {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      const opened = marker(line, FRAME_FILE_PREFIX);
      if (opened !== null) {
        if (path !== null) {
          unclosed.add(path);
        }
        path = opened;
        lines = [];
      } else if (path !== null && marker(line, FRAME_END_PREFIX) === path) {
        const content = withoutFence(path, lines);
        if (content === null) {
          unclosed.add(path);
        } else {
          files.set(path, content.length === 0 ? '' : `${content.join('\n')}\n`);
        }
        path = null;
      } else if (path !== null) {
        lines.push(line);
      }
    }
    if (path !== null) {
      unclosed.add(path);
    }
  }
  return { files, unclosed: [...unclosed].filter((path) => !files.has(path)) };
}

/** The lines inside a code fence that wraps the whole file, or null when it is cut or has text after. */
function withoutFence(path: string, lines: string[]): string[] | null {
  const filled = lines.flatMap((line, index) => (line.trim() === '' ? [] : [index]));
  const start = filled[0] ?? 0;
  const end = filled.at(-1) ?? 0;
  const [, fence, label = ''] = FENCE_LINE.exec(lines.at(start) ?? '') ?? [];
  if (fence === undefined) {
    return lines;
  }
  const keepsFences = FENCE_KEEPING_NAME.test(fileName(path));
  if (keepsFences && !DOCUMENT_FENCE_LABEL.test(label.trim())) {
    return lines;
  }
  const closing = FENCE_LINE.exec(lines.at(end) ?? '');
  const closes = closing?.[1]?.startsWith(fence) === true && closing[2]?.trim() === '';
  if (end > start && closes) {
    return lines.slice(start + 1, end);
  }
  return keepsFences ? lines : null;
}

function marker(line: string, prefix: string): string | null {
  const trimmed = line.trimEnd();
  return trimmed.startsWith(prefix) && trimmed.endsWith(FRAME_SUFFIX)
    ? trimmed.slice(prefix.length, -FRAME_SUFFIX.length).trim()
    : null;
}
