import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** `filePath` is the worker's own copy of the input, named by the worker. */
export function readInput(filePath: string): Promise<Buffer> {
  return readFile(filePath);
}

/** The name on disk is a counter and a format from a closed enum: no user text. */
export async function writeOutput(
  scratchDir: string,
  index: number,
  format: string,
  bytes: Buffer,
): Promise<string> {
  const target = path.join(scratchDir, `out-${String(index)}.${format}`);
  await writeFile(target, bytes, { flag: 'wx' });
  return target;
}
