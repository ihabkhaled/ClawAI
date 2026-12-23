import type { JobReplyOutput } from '@claw/shared-convert';
import { FileEngineId, type FileFormat } from '@claw/shared-types';

import {
  DEFAULT_OUTPUT_NAME,
  FORBIDDEN_NAME_CHARS,
  HIDDEN_NAME_CHARS,
  KNOWN_EXTENSION,
  MAX_OUTPUT_BASE_CHARS,
  PROGRAM_DOT,
} from '../constants/file-transform.constants';
import type { TransformJob } from '../types/file-transform.types';
import { isArchiveFormat, namedFormat } from './source-format.utility';

/** A name without the extension of a format this service knows. Any other ending is part of the name. */
export function baseName(name: string): string {
  return namedFormat(name) === null ? name : name.replace(KNOWN_EXTENSION, '');
}

/** Dots and spaces off both ends. A pattern for this takes quadratic time on a hostile name. */
function withoutEdgeDots(name: string): string {
  const letters = [...name];
  const inner = [...letters.keys()].filter((index) => !'. '.includes(letters.at(index) ?? ''));
  return letters.slice(inner.at(0) ?? letters.length, (inner.at(-1) ?? 0) + 1).join('');
}

/**
 * A name that is safe to store, show and download, whoever proposed it: the user, the engine or the
 * source file. The extension is always the one of the bytes.
 */
export function outputName(proposed: string, format: FileFormat): string {
  const cleaned = baseName(proposed.replaceAll(HIDDEN_NAME_CHARS, ''))
    .replaceAll(FORBIDDEN_NAME_CHARS, '_')
    .replaceAll(/\.{2,}/gu, '_')
    .replaceAll(PROGRAM_DOT, '_')
    .trim();
  const base = withoutEdgeDots([...cleaned].slice(0, MAX_OUTPUT_BASE_CHARS).join(''));
  return `${base === '' ? DEFAULT_OUTPUT_NAME : base}.${format}`;
}

/** Something taken out of an archive (or its listing): the file has a name of its own. */
export function isArchiveEntry(
  { engine }: TransformJob,
  { format }: { format: FileFormat },
): boolean {
  return engine === FileEngineId.ARCHIVE && !isArchiveFormat(format);
}

/** The one source an output was made from, or undefined when several went into it. */
function onlySource(job: TransformJob, { sources }: JobReplyOutput): number | undefined {
  const used = sources ?? [...job.sources.keys()];
  return used.length === 1 ? used[0] : undefined;
}

/**
 * What each file of an answer is called. The user's own words come first; a file made from one
 * source keeps that source's name; otherwise (pages, entries, a comparison) the engine names it.
 */
export function outputNames(job: TransformJob, outputs: readonly JobReplyOutput[]): string[] {
  const asked = job.request.outputName;
  const taken = new Map<string, number>();
  const madeFrom = outputs.map((output) => onlySource(job, output));
  return outputs.map((output, index) => {
    const source = madeFrom.at(index);
    const isOnlyOne = madeFrom.filter((other) => other === source).length === 1;
    const sourceName =
      source === undefined || !isOnlyOne || isArchiveEntry(job, output)
        ? undefined
        : job.sources.at(source)?.name;
    const engineName = output.suggestedName ?? job.sources.at(source ?? 0)?.name;
    const name = outputName(asked ?? sourceName ?? engineName ?? '', output.format);
    const count = (taken.get(name.toLowerCase()) ?? 0) + 1;
    taken.set(name.toLowerCase(), count);
    return count === 1 ? name : outputName(`${baseName(name)} ${String(count)}`, output.format);
  });
}
