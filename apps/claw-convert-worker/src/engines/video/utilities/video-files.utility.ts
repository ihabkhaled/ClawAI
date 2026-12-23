import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { FileErrorCode, type FileFormat } from '@claw/shared-types';

import { decodeText } from '../../data/utilities/text.utility';
import { refuse } from './video-refusal.utility';

/** Output and temporary names are made here: a fixed word, numbers and an enum extension. */
export function scratchPath(scratchDir: string, stem: string, format: FileFormat): string {
  return path.join(scratchDir, `${stem}.${format}`);
}

/** Frees the disk, which every job of the container shares, of all that one source left. */
export async function removeStem(scratchDir: string, stem: string): Promise<void> {
  const names = await readdir(scratchDir);
  const own = names.filter((name) => name.startsWith(`${stem}.`) || name.startsWith(`${stem}-`));
  await Promise.all(own.map((name) => rm(path.join(scratchDir, name), { force: true })));
}

export async function sizeOf(filePath: string): Promise<number> {
  const info = await stat(filePath).catch(() => null);
  return info?.isFile() === true ? info.size : 0;
}

/** UTF-8 only: anything else is refused instead of being turned into mojibake. */
export async function readUtf8(filePath: string): Promise<string> {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await readFile(filePath));
  } catch {
    return refuse(FileErrorCode.SOURCE_CORRUPT);
  }
}

/** A user's own text file: UTF-8, UTF-16, or the code page an old subtitle editor saved it in. */
export async function readText(filePath: string): Promise<string> {
  const bytes = await readFile(filePath);
  try {
    return decodeText(bytes);
  } catch {
    return refuse(FileErrorCode.SOURCE_CORRUPT);
  }
}

export function writeText(filePath: string, content: string): Promise<void> {
  return writeFile(filePath, content, 'utf8');
}
