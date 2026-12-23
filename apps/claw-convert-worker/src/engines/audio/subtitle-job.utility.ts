import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobResult,
  FileLossNote,
} from '@claw/shared-types';

import type { AudioSettingValues, Outcome, SubtitleCue } from './audio.types';
import { done, fail, overLimit } from './audio-outcome.utility';
import { parseCues } from './subtitle-parse.utility';
import { writeCues } from './subtitle-write.utility';

function textEncoding(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return 'utf-16le';
  }
  return bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
}

/** UTF-8 or BOM-marked UTF-16. Anything else is refused, never guessed into mojibake. */
export function decodeText(bytes: Buffer): string | null {
  try {
    const text = new TextDecoder(textEncoding(bytes), { fatal: true }).decode(bytes);
    return text.includes('\0') ? null : text;
  } catch {
    return null;
  }
}

async function readCues(
  job: FileJob,
  { lastCueSec, maxCues }: AudioSettingValues,
): Promise<Outcome<SubtitleCue[]>> {
  const [input, ...others] = job.inputs;
  if (input === undefined || others.length > 0) {
    return fail(FileErrorCode.UNSUPPORTED_SOURCE, { inputs: job.inputs.length });
  }
  if (input.bytes > job.limits.maxInputBytes) {
    return overLimit('inputBytes', job.limits.maxInputBytes, input.bytes);
  }
  const text = decodeText(await readFile(input.path));
  if (text === null) {
    return fail(FileErrorCode.SOURCE_CORRUPT);
  }
  const cues = parseCues(text, input.format, lastCueSec);
  if (cues === null) {
    return fail(FileErrorCode.NO_SUBTITLE_TRACK);
  }
  return cues.length > maxCues ? overLimit('subtitleCues', maxCues, cues.length) : done(cues);
}

/** Reads the written file back: the same words, or as many cues as went in. */
async function verified(
  job: FileJob,
  target: string,
  written: string,
  cues: number,
  lastCueSec: number,
): Promise<boolean> {
  const reread = decodeText(await readFile(target));
  return reread !== null && job.outputFormat !== FileFormat.TXT
    ? parseCues(reread, job.outputFormat, lastCueSec)?.length === cues
    : reread === written;
}

export async function convertSubtitles(
  job: FileJob,
  values: AudioSettingValues,
): Promise<FileJobResult> {
  const [op] = job.ops;
  if (op !== undefined) {
    return fail(FileErrorCode.UNSUPPORTED_FORMAT, { op: op.type });
  }
  const cues = await readCues(job, values);
  if (!cues.ok) {
    return cues;
  }
  const written = writeCues(cues.value, job.outputFormat);
  const bytes = Buffer.byteLength(written);
  if (bytes > job.limits.maxOutputBytes) {
    return overLimit('outputBytes', job.limits.maxOutputBytes, bytes);
  }
  const target = path.join(job.scratchDir, `out-0.${job.outputFormat}`);
  await writeFile(target, written);
  if (!(await verified(job, target, written, cues.value.length, values.lastCueSec))) {
    return fail(FileErrorCode.VERIFY_FAILED, { check: 'subtitles' });
  }
  // Someone who asks for the plain words expects no markup.
  const isReduced =
    job.outputFormat !== FileFormat.TXT && cues.value.some((cue) => cue.isReduced === true);
  return {
    ok: true,
    outputs: [{ path: target, format: job.outputFormat, bytes }],
    ...(isReduced && { lossNotes: [FileLossNote.FORMATTING] }),
  };
}
