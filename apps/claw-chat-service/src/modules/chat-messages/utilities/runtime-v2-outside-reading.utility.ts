import { PLUGIN_TAINT_METADATA_KEY } from '../constants/plugin-tools.constants';
import { RUNTIME_V2_TYPED_LINK_PATTERN } from '../constants/runtime-v2-outside-reading.constants';
import type { AssembledContext } from '../types/context.types';
import type { RuntimeV2RunCarriers } from '../types/runtime-v2-run-carriers.types';
import { redactArchivePasswords } from './archive-password.utility';

/**
 * What the user typed, when the run may read a link from it; undefined otherwise. Only `clientIntent` counts: the
 * composed prompt can hold workspace files, and a link inside one must never be opened on its own. Read-only runs
 * only (a run that can write has its own web tool, under its approvals), and only when the client said it asks.
 */
export function runtimeLinkText(
  metadata: unknown,
  carriers: RuntimeV2RunCarriers,
): string | undefined {
  if (!carriers.readOnly || carriers.outsideReading !== true) return undefined;
  if (typeof metadata !== 'object' || metadata === null) return undefined;
  const { clientIntent, parentThreadId } = metadata as Record<string, unknown>;
  // A sub-agent's task is written by a model, not typed by the user.
  if (parentThreadId !== undefined || typeof clientIntent !== 'string') return undefined;
  return RUNTIME_V2_TYPED_LINK_PATTERN.test(clientIntent)
    ? redactArchivePasswords(clientIntent)
    : undefined;
}

/** The context with each oversized file that was read in parts replaced by its notes, marked as such. */
export function withRuntimeFileNotes<T extends AssembledContext>(
  context: T,
  notes: Readonly<Record<string, string>> | undefined,
): T & { runtimeReadNotes?: true } {
  if (notes === undefined || !context.fileContents.some((file) => Object.hasOwn(notes, file.id))) {
    return context;
  }
  return {
    ...context,
    fileContents: context.fileContents.map((file) =>
      Object.hasOwn(notes, file.id) ? { ...file, extractedText: notes[file.id] ?? '' } : file,
    ),
    oversizedFiles: (context.oversizedFiles ?? []).filter(
      (file) => !Object.hasOwn(notes, file.fileId),
    ),
    runtimeReadNotes: true,
  };
}

/**
 * The marker a stored agent answer carries when a link or the notes of a large file went into it, so a client reading
 * the history asks before its next change.
 */
export function runtimeOutsideMetaPart(
  context: AssembledContext & { runtimeReadNotes?: true },
): Record<string, unknown> {
  const read =
    context.runtimeReadNotes === true ||
    (context.mediaLinkEvidence ?? '').length > 0 ||
    (context.linkedMediaFileIds?.length ?? 0) > 0;
  return read ? { [PLUGIN_TAINT_METADATA_KEY]: true } : {};
}
