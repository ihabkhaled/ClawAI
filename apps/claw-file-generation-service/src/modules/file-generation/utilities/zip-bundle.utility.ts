import { csvSafeCell } from '@claw/shared-types';
import { stringify } from 'csv-stringify/sync';
import JSZip from 'jszip';

import {
  CODE_LANGUAGE_EXTENSIONS,
  ZIP_DIRECTORY_CHARACTER,
  ZIP_FILE_BLOCKS,
  ZIP_FILENAME_HINT,
  ZIP_MAX_HINT_DIRECTORIES,
  ZIP_MAX_HINT_LENGTH,
} from '../constants/document-render.constants';
import {
  BIDI_AND_HIDDEN_CHARS,
  NON_ASCII,
  TRAILING_DOT_OR_SPACE_CHARS,
  UTF8_BOM,
  WINDOWS_RESERVED_NAME,
} from '../constants/text-safety.constants';
import { BlockKind } from '../enums/document-node.enum';
import { FileRenderErrorCode } from '../enums/file-render-error-code.enum';
import { FileRenderError } from '../errors/file-render.error';
import type { FileRenderLimits } from '../types/file-render.types';
import type { DocumentBlock, TableBlock } from '../types/markdown-document.types';
import type { BundleFile } from '../types/office-document.types';
import { LimitUnit } from '../../../common/enums';
import { trimEndChars } from '../../../common/utilities/trim-chars.utility';
import { tableRows } from './document-table.utility';
import { defaultFileRenderLimits } from './file-render-limits.utility';
import { blockText, flattenBlocks } from './markdown-document.utility';

/**
 * The answer as a zip (F3b, ADR-108):
 * - `README.md` holds the whole answer;
 * - every code block is its own file, named by the line above it when that
 *   line names one, else `snippet-N.<ext>` from its language;
 * - every table is `table-N.csv`.
 *
 * Paths come from the model, so they are cleaned before they reach the
 * archive. There are no absolute paths, no `..` and no backslashes, so
 * extracting the zip can never write outside its folder (zip-slip). Too many
 * files or too many bytes refuse the whole zip: nothing is left out quietly.
 */
export async function buildBundle(
  markdown: string,
  blocks: DocumentBlock[],
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Promise<Buffer> {
  const files = bundleFiles(markdown, blocks, limits);
  assertWithinZipLimits(files, limits);
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file.path, file.content, { createFolders: false });
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export function bundleFiles(
  markdown: string,
  blocks: DocumentBlock[],
  limits: FileRenderLimits = defaultFileRenderLimits(),
): BundleFile[] {
  const files: BundleFile[] = [{ path: 'README.md', content: markdown }];
  const used = new Set<string>(['readme.md']);
  const folders = new Set<string>();
  const copies = new Map<string, number>();
  let hint: string | null = null;
  let snippets = 0;
  let tables = 0;
  const flat = flattenBlocks(blocks);
  // Counted first: thousands of blocks must not be named before they are refused.
  assertFileCount(1 + flat.filter((block) => ZIP_FILE_BLOCKS.has(block.kind)).length, limits);
  for (const block of flat) {
    if (block.kind === BlockKind.CODE) {
      snippets += 1;
      const extension = CODE_LANGUAGE_EXTENSIONS[block.language?.toLowerCase() ?? ''] ?? 'txt';
      const fallback =
        extension === 'Dockerfile' ? 'Dockerfile' : `snippet-${String(snippets)}.${extension}`;
      const named = namedPath(hint, extension, limits.zipMaxPathChars);
      const path = named !== null && fits(named, used, folders) ? named : fallback;
      files.push({ path: unique(path, used, folders, copies), content: `${block.text}\n` });
      hint = null;
    } else if (block.kind === BlockKind.TABLE) {
      tables += 1;
      files.push({
        path: unique(`table-${String(tables)}.csv`, used, folders, copies),
        content: tableCsv(block, limits.csvBomEnabled),
      });
      hint = null;
    } else {
      const text = blockText(block).trim();
      hint = text.length > 0 && text.length <= ZIP_MAX_HINT_LENGTH ? text : null;
    }
  }
  return files;
}

function zipLimitError(
  problem: string,
  got: number,
  limit: number,
  what: LimitUnit,
): FileRenderError {
  const message = `${problem} No file was made.`;
  return new FileRenderError(FileRenderErrorCode.LIMIT_EXCEEDED, message, { limit, got, what });
}

function assertFileCount(count: number, limits: FileRenderLimits): void {
  const { zipMaxFiles } = limits;
  if (count > zipMaxFiles) {
    const problem = `A zip can hold at most ${String(zipMaxFiles)} files.`;
    throw zipLimitError(problem, count, zipMaxFiles, LimitUnit.FILES);
  }
}

function assertWithinZipLimits(files: BundleFile[], limits: FileRenderLimits): void {
  const { zipMaxEntryBytes, zipMaxTotalBytes } = limits;
  let total = 0;
  let largest = 0;
  for (const { content } of files) {
    const size = Buffer.byteLength(content, 'utf8');
    total += size;
    largest = Math.max(largest, size);
  }
  if (largest > zipMaxEntryBytes) {
    const problem = `A file in a zip can be at most ${String(zipMaxEntryBytes)} bytes.`;
    throw zipLimitError(problem, largest, zipMaxEntryBytes, LimitUnit.BYTES);
  }
  if (total > zipMaxTotalBytes) {
    const problem = `The files of a zip can be at most ${String(zipMaxTotalBytes)} bytes together.`;
    throw zipLimitError(problem, total, zipMaxTotalBytes, LimitUnit.BYTES);
  }
}

/**
 * A relative path inside the archive named in `hint`, or null when there is
 * none or it is unsafe. Bidi controls are dropped and full-width forms folded
 * before the checks, so neither can spell `..` or a fake extension.
 */
export function safeBundlePath(
  hint: string | null,
  maxChars: number = defaultFileRenderLimits().zipMaxPathChars,
): string | null {
  if (hint === null) {
    return null;
  }
  const cleaned = hint.normalize('NFKC').replaceAll(BIDI_AND_HIDDEN_CHARS, '');
  const named = namedFileInHint(cleaned.replaceAll('\\', '/'));
  if (named === null) {
    return null;
  }
  const segments = named.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  if (
    segments.length === 0 ||
    segments.some((segment) => segment === '..' || segment.startsWith('.'))
  ) {
    return null;
  }
  const path = segments.map(portableSegment).join('/');
  return path.length > maxChars ? null : path;
}

/** A segment Windows can create: no reserved device name, no trailing dot. */
function portableSegment(segment: string): string {
  const trimmed = trimEndChars(segment, TRAILING_DOT_OR_SPACE_CHARS);
  return WINDOWS_RESERVED_NAME.test(trimmed) ? `_${trimmed}` : trimmed;
}

/**
 * The first file name in `text` with up to ZIP_MAX_HINT_DIRECTORIES directories before it
 * ("lib/util.go", "../x.py", "lib.v1/app.py"). Same result as the old single regex
 * `([\w.-]+/){0,4}name`, but a directory is a deterministic run of path characters, so it is
 * walked in code and no regex repeats a group that itself repeats (CodeQL js/polynomial-redos).
 */
function namedFileInHint(text: string): string | null {
  for (let start = 0; start < text.length; start += 1) {
    const found = namedFileAt(text, start);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

function namedFileAt(text: string, start: number): string | null {
  const nameStarts = [start];
  let position = start;
  while (nameStarts.length <= ZIP_MAX_HINT_DIRECTORIES) {
    let end = position;
    while (end < text.length && ZIP_DIRECTORY_CHARACTER.test(text.charAt(end))) {
      end += 1;
    }
    if (end === position || text.charAt(end) !== '/') {
      break;
    }
    position = end + 1;
    nameStarts.push(position);
  }
  // Greedy like the regex: the most directories first, then fewer.
  for (const nameStart of [...nameStarts].reverse()) {
    ZIP_FILENAME_HINT.lastIndex = nameStart;
    const name = ZIP_FILENAME_HINT.exec(text);
    if (name !== null) {
      return text.slice(start, nameStart + name[0].length);
    }
  }
  return null;
}

/** The hinted path, when it names a file of this block's kind. */
function namedPath(hint: string | null, extension: string, maxChars: number): string | null {
  const path = safeBundlePath(hint, maxChars);
  if (path === null || extension === 'txt') {
    return path;
  }
  return path.toLowerCase().endsWith(`.${extension.toLowerCase()}`) || path === extension
    ? path
    : null;
}

/** Whether a path can sit in the archive: no file where a folder is, nor the reverse. */
function fits(path: string, used: Set<string>, folders: Set<string>): boolean {
  return !folders.has(path.toLowerCase()) && parentsOf(path).every((parent) => !used.has(parent));
}

function parentsOf(path: string): string[] {
  const segments = path.toLowerCase().split('/');
  return segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join('/'));
}

/** `copies` remembers the next number per name, so many equal names never recount from two. */
function unique(
  path: string,
  used: Set<string>,
  folders: Set<string>,
  copies: Map<string, number>,
): string {
  const key = path.toLowerCase();
  let copy = copies.get(key) ?? 2;
  let candidate = path;
  for (; used.has(candidate.toLowerCase()) || folders.has(candidate.toLowerCase()); copy += 1) {
    const dot = path.lastIndexOf('.');
    candidate =
      dot > 0
        ? `${path.slice(0, dot)}-${String(copy)}${path.slice(dot)}`
        : `${path}-${String(copy)}`;
  }
  copies.set(key, copy);
  used.add(candidate.toLowerCase());
  for (const parent of parentsOf(candidate)) {
    folders.add(parent);
  }
  return candidate;
}

function tableCsv(table: TableBlock, bomEnabled: boolean): string {
  const csv = stringify(tableRows(table).map((row) => row.map(csvSafeCell)));
  return bomEnabled && NON_ASCII.test(csv) ? `${UTF8_BOM}${csv}` : csv;
}
