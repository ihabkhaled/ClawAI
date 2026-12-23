import {
  FileErrorCode,
  type FileJob,
  type FileJobInput,
  type FileJobMiss,
  type FileJobOutput,
  type FileJobResult,
  FileLossNote,
} from '@claw/shared-types';

import type { AudioPlan, AudioSettingValues, Outcome } from './audio.types';
import { encodeOutput } from './audio-encode.utility';
import { done, fail, overLimit } from './audio-outcome.utility';
import { planAudio } from './audio-plan.utility';
import { audioRefusal } from './audio-switches.utility';

/** The inputs behind each output: all of them joined, or one each. */
function groupInputs(job: FileJob, plan: AudioPlan): Outcome<FileJobInput[][]> {
  const total = job.inputs.reduce((sum, input) => sum + input.bytes, 0);
  if (total > job.limits.maxInputBytes) {
    return overLimit('inputBytes', job.limits.maxInputBytes, total);
  }
  const groups =
    plan.merge === null
      ? job.inputs.map((input) => [input])
      : [plan.merge.flatMap((index) => job.inputs.at(index) ?? [])];
  return groups.length > job.limits.maxOutputFiles
    ? overLimit('outputFiles', job.limits.maxOutputFiles, groups.length)
    : done(groups);
}

function lossNotes(plan: AudioPlan, isReduced: boolean, hadTags: boolean): FileLossNote[] {
  const notes: FileLossNote[] = [];
  if (isReduced) {
    notes.push(FileLossNote.QUALITY);
  }
  if (hadTags && !plan.keepMetadata) {
    notes.push(FileLossNote.METADATA);
  }
  return notes;
}

/** Merge gives one file or nothing; otherwise each input stands alone and misses are listed. */
export async function convertAudio(
  job: FileJob,
  values: AudioSettingValues,
): Promise<FileJobResult> {
  const refused = audioRefusal(job, values);
  if (refused !== null) {
    return refused;
  }
  const planned = planAudio(job.ops, job.inputs.length);
  if (!planned.ok) {
    return planned;
  }
  const plan = planned.value;
  const groups = groupInputs(job, plan);
  if (!groups.ok) {
    return groups;
  }
  const outputs: FileJobOutput[] = [];
  const missed: FileJobMiss[] = [];
  let hadTags = false;
  let isReduced = false;
  const infoNotes = new Set<string>();
  for (const [index, group] of groups.value.entries()) {
    const made = await encodeOutput(job, plan, group, index, values);
    if (made.ok) {
      const sources = group.map((input) => job.inputs.indexOf(input));
      outputs.push({ ...made.value.output, sources });
      hadTags ||= made.value.hadTags;
      isReduced ||= made.value.isReduced;
      for (const note of made.value.notes) {
        infoNotes.add(note);
      }
    } else {
      const { errorCode, errorParams } = made;
      missed.push({ inputIndex: index, errorCode, ...(errorParams && { errorParams }) });
    }
    if (job.signal.aborted) {
      return fail(FileErrorCode.CONVERSION_FAILED);
    }
  }
  const [first, ...rest] = outputs;
  if (first === undefined) {
    const [miss] = missed;
    return fail(miss?.errorCode ?? FileErrorCode.SOURCE_MISSING, miss?.errorParams);
  }
  const notes = lossNotes(plan, isReduced, hadTags);
  return {
    ok: true,
    outputs: [first, ...rest],
    ...(notes.length > 0 && { lossNotes: notes }),
    ...(missed.length > 0 && { missed }),
    ...(infoNotes.size > 0 && { info: { notes: [...infoNotes] } }),
  };
}
