import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

import {
  FileErrorCode,
  FileFormat,
  type FileJobLimits,
  type FileJobOutput,
  type FileJobResult,
} from '@claw/shared-types';
import { fileTypeFromFile } from 'file-type';

import { SNIFFED_FORMATS } from '../constants/sniff.constants';

function reject(check: string): FileJobResult {
  return { ok: false, errorCode: FileErrorCode.VERIFY_FAILED, errorParams: { check } };
}

function tooMuch(limit: string, got: number): FileJobResult {
  return { ok: false, errorCode: FileErrorCode.LIMIT_EXCEEDED, errorParams: { limit, got } };
}

/** For binary formats the first bytes must agree with the claimed format: no renamed files. */
async function looksLike(filePath: string, format: FileFormat): Promise<boolean> {
  const accepted = SNIFFED_FORMATS.get(format);
  if (accepted === undefined) {
    return true;
  }
  const detected = await fileTypeFromFile(filePath).catch(() => null);
  return detected !== null && detected !== undefined && accepted.includes(detected.ext);
}

async function inspect(
  output: FileJobOutput,
  workDir: string,
): Promise<{ check: string } | { bytes: number }> {
  const info = await lstat(output.path).catch(() => null);
  if (!info?.isFile()) {
    return { check: 'missing' };
  }
  const inside = path.relative(await realpath(workDir), await realpath(output.path));
  if (inside.startsWith('..') || path.isAbsolute(inside)) {
    return { check: 'location' };
  }
  if (info.size === 0) {
    return { check: 'empty' };
  }
  const known = Object.values(FileFormat).includes(output.format);
  return known && (await looksLike(output.path, output.format))
    ? { bytes: info.size }
    : { check: 'format' };
}

/**
 * The worker's own check on top of the engine's: every output is a regular, non-empty file inside
 * the job directory, within the count and size limits, and of the type it claims.
 */
export async function verifyOutputs(
  result: FileJobResult,
  workDir: string,
  limits: FileJobLimits,
): Promise<FileJobResult> {
  if (!result.ok) {
    return result;
  }
  if (result.outputs.length > limits.maxOutputFiles) {
    return tooMuch('outputFiles', result.outputs.length);
  }
  let total = 0;
  const outputs: FileJobOutput[] = [];
  for (const output of result.outputs) {
    const checked = await inspect(output, workDir);
    if ('check' in checked) {
      return reject(checked.check);
    }
    total += checked.bytes;
    outputs.push({ ...output, bytes: checked.bytes });
  }
  const [first, ...rest] = outputs;
  if (first === undefined) {
    return reject('empty');
  }
  return total > limits.maxOutputBytes
    ? tooMuch('outputBytes', total)
    : { ...result, outputs: [first, ...rest] };
}
