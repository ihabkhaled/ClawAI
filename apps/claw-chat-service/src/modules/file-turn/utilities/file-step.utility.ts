import type { FeatureReleaseReason } from '@claw/shared-entitlements';
import { FileErrorCode } from '@claw/shared-types';

import type { FileSlot } from '../../chat-messages/types/file-render.types';
import { FileLane } from '../enums/file-lane.enum';
import { FileRefOrigin } from '../enums/file-ref-origin.enum';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileRoute, SlotCounter } from '../types/file-route.types';
import type { FileTransformResult } from '../types/file-transform.types';
import type { FileRef, FileTurnOutcome } from '../types/file-turn.types';
import { onlyStep } from './file-route.utility';
import { reply, withNotes } from './file-turn-outcome.utility';

/** A file made on the way stands for the source it came from. */
export function carried([first]: readonly FileRef[]): Pick<FileRef, 'handle' | 'origin'> {
  return { handle: first?.handle ?? 'THREAD', origin: first?.origin ?? FileRefOrigin.NOW };
}

/** The next free number for a job of the turn. */
export function takeSlot(slots: SlotCounter): number {
  const { next } = slots;
  slots.next += 1;
  return next;
}

/** Work nobody had a place for, or no engine to do it, is no failed file of the user. */
export function refusedBecause(
  result: FileTransformResult | undefined,
): FeatureReleaseReason | undefined {
  const notStarted =
    result?.ok === false &&
    (result.errorCode === FileErrorCode.BUSY ||
      result.errorCode === FileErrorCode.ENGINE_UNAVAILABLE);
  return notStarted ? 'BUSY' : undefined;
}

/** A file that is wanted in the type it has: it is handed over as it is. */
export function readyFile(route: FileRoute): FileTransformResult[] | null {
  const step = onlyStep(route);
  if (step?.choice.lane !== FileLane.SAME) {
    return null;
  }
  const outputs = step.sources.flatMap(
    ({ fileId, name: filename, mimeType = '', sizeBytes = 0 }) =>
      fileId === undefined ? [] : [{ fileId, filename, mimeType, sizeBytes, format: route.format }],
  );
  return [{ format: route.format, ok: true, outputs, lossNotes: [], missed: [] }];
}

/** Said under a file that is being laid out; a refusal stays the only sentence. */
export function withCardNotes(outcome: FileTurnOutcome, notes: readonly string[]): FileTurnOutcome {
  return outcome.kind === FileTurnOutcomeKind.REPLY &&
    outcome.reply.response.fileGenerationId !== undefined
    ? reply(withNotes(outcome.reply, notes))
    : outcome;
}

/** The routes that are one job of the converter, those of one engine and one source together. */
export function workerJobs(routes: readonly FileRoute[]): FileRoute[][] {
  const groups = new Map<string, FileRoute[]>();
  for (const route of routes) {
    const step = onlyStep(route);
    if (step?.choice.lane === FileLane.TRANSFORM) {
      // An edit is planned for one type at a time.
      const own = step.choice.needsEditPlan === true ? route.format : '';
      const files = step.sources.map((ref) => ref.fileId ?? ref.handle);
      const key = JSON.stringify([step.choice, step.ops, files, own]);
      groups.set(key, [...(groups.get(key) ?? []), route]);
    }
  }
  return [...groups.values()];
}

/** A step before the last one: a number of its own, or it would be taken for the finished file. */
export function stepSlot(slot: FileSlot): FileSlot {
  return { ...slot, operationIndex: slot.operationIndex + 1 };
}
