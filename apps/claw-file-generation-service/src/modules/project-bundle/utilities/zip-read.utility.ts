import JSZip from 'jszip';

import { LimitUnit } from '../../../common/enums';
import {
  ZIP_END_RECORD_BYTES,
  ZIP_END_RECORD_SIGNATURE,
  ZIP_FILE_TYPE_MASK,
  ZIP_MAX_COMMENT_BYTES,
  ZIP_SYMLINK_MODE,
} from '../constants/project-bundle.constants';
import { ProjectReason } from '../enums/project.enum';
import { ProjectError } from '../errors/project.error';
import type { ProjectLimits } from '../types/project.types';
import { pathIssues } from './path-safety.utility';

/** Entry count from the end record, read before the archive is parsed. */
function declaredEntries(bytes: Buffer): number {
  const last = bytes.length - ZIP_END_RECORD_BYTES;
  for (let at = last; at >= Math.max(0, last - ZIP_MAX_COMMENT_BYTES); at -= 1) {
    if (bytes.readUInt32LE(at) === ZIP_END_RECORD_SIGNATURE) {
      return bytes.readUInt16LE(at + 10);
    }
  }
  throw new ProjectError(ProjectReason.SOURCE_CORRUPT);
}

/** Inflates one entry and stops as soon as it passes `maxBytes`, whatever its header claims. */
function inflate(entry: JSZip.JSZipObject, used: number, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = entry.nodeStream('nodebuffer');
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (used + size > maxBytes) {
        stream.pause();
        reject(ProjectError.limit(maxBytes, used + size, LimitUnit.BYTES));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', () => reject(new ProjectError(ProjectReason.SOURCE_CORRUPT)));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

async function openBounded(bytes: Buffer, limits: ProjectLimits): Promise<JSZip.JSZipObject[]> {
  if (bytes.length < ZIP_END_RECORD_BYTES) {
    throw new ProjectError(ProjectReason.SOURCE_CORRUPT);
  }
  const entries = declaredEntries(bytes);
  // Folder entries count too, so allow as many folders as files.
  if (entries > limits.maxFiles * 2) {
    throw ProjectError.limit(limits.maxFiles, entries, LimitUnit.FILES);
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new ProjectError(ProjectReason.SOURCE_CORRUPT);
  }
  const all = Object.values(zip.files);
  // A repeated name would silently replace a file.
  if (all.length < entries) {
    throw new ProjectError(ProjectReason.SOURCE_CORRUPT);
  }
  return all.filter((entry) => !entry.dir);
}

/** An existing project ZIP, bounded in entries and bytes. Any unsafe entry refuses the whole file. */
export async function readProjectZip(
  zipBytes: Uint8Array,
  limits: ProjectLimits,
): Promise<Map<string, Buffer>> {
  const bytes = Buffer.from(zipBytes);
  if (bytes.length > limits.maxZipBytes) {
    throw ProjectError.limit(limits.maxZipBytes, bytes.length, LimitUnit.BYTES);
  }
  const files = await openBounded(bytes, limits);
  if (files.length > limits.maxFiles) {
    throw ProjectError.limit(limits.maxFiles, files.length, LimitUnit.FILES);
  }
  for (const entry of files) {
    const mode = Number(entry.unixPermissions ?? 0);
    const original = entry.unsafeOriginalName ?? entry.name;
    if ((mode & ZIP_FILE_TYPE_MASK) === ZIP_SYMLINK_MODE || original !== entry.name) {
      throw new ProjectError(ProjectReason.UNSAFE_PATH, { files: original });
    }
  }
  const bad = pathIssues(
    files.map((entry) => entry.name),
    limits,
  );
  if (bad.length > 0) {
    const names = bad.map((issue) => issue.path).join(', ');
    throw new ProjectError(ProjectReason.UNSAFE_PATH, { files: names }, bad);
  }
  const tree = new Map<string, Buffer>();
  let total = 0;
  for (const entry of files) {
    const content = await inflate(entry, total, limits.maxTotalBytes);
    total += content.length;
    tree.set(entry.name, content);
  }
  return tree;
}
