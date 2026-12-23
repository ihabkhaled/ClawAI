import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { FileErrorCode, type FileFormat, type FileJobOutput } from '@claw/shared-types';

import { ImageFailure } from './image-failure';

/**
 * Every file access of the engine. Input paths come from the worker; output names are built here
 * from a fixed stem, an index and a closed format enum, never from user text.
 */
export async function readInput(filePath: string): Promise<Buffer> {
  try {
    return await readFile(filePath);
  } catch {
    throw new ImageFailure(FileErrorCode.SOURCE_MISSING);
  }
}

export async function writeScratch(dir: string, name: string, data: Buffer): Promise<string> {
  const target = path.join(dir, name);
  await writeFile(target, data, { flag: 'wx' });
  return target;
}

export async function writeOutput(
  dir: string,
  name: string,
  format: FileFormat,
  data: Buffer,
): Promise<FileJobOutput> {
  const target = await writeScratch(dir, name, data);
  return { path: target, format, bytes: data.length, suggestedName: name };
}

/** The first of the named files a tool produced, or null. */
export async function readFirst(dir: string, names: readonly string[]): Promise<Buffer | null> {
  for (const name of names) {
    const data = await readFile(path.join(dir, name)).catch(() => null);
    if (data !== null) {
      return data;
    }
  }
  return null;
}
