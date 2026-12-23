import {
  FILE_FORMAT_SAME,
  FileAction,
  FileFormat,
  FileInputFamily,
  type FileIntent,
  resolveFileFormat,
} from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import { DELIVERED_FILE_IDS_METADATA_KEY } from '../../chat-messages/constants/link-file.constants';
import { ANSWER_LOOKUP } from '../constants/answer-lookup.constants';
import { ARCHIVE_STEP_FORMATS } from '../constants/file-lane.constants';
import { SINGLES_OUT_PATTERN } from '../constants/packed-again.constants';
import type { FileRef } from '../types/file-turn.types';
import { answerText } from './answer-text.utility';
import { spokenFormatOf } from './answer-words.utility';
import { metadataValue } from './file-candidates.utility';
import { isFamily } from './file-format.utility';

/** Packing loose files "in the same type", or in the type they have, can only mean a ZIP. */
export function packingFormats(intent: FileIntent, sources: readonly FileRef[]): FileIntent {
  const own = new Set<string | null>(sources.flatMap(({ format }) => format ?? []));
  const isLoose =
    sources.length > 0 && !sources.some((ref) => isFamily(ref, FileInputFamily.ARCHIVE));
  return intent.action === FileAction.ARCHIVE && isLoose
    ? {
        ...intent,
        outputFormats: intent.outputFormats.map((name) =>
          name === FILE_FORMAT_SAME || own.has(resolveFileFormat(name)) ? FileFormat.ZIP : name,
        ),
      }
    : intent;
}

/**
 * "Zip it again" after an archive was unpacked into several files: "it" is all of them, though a
 * model that takes the newest file names only the first. One he singles out himself stays alone.
 */
export function withWholeUnpacking(
  named: readonly FileRef[],
  known: readonly FileRef[],
  { outputFormats }: FileIntent,
  latest: ChatMessage,
  messages: readonly ChatMessage[],
): readonly FileRef[] {
  const [only, ...more] = named;
  const packs =
    outputFormats.length > 0 &&
    outputFormats.every((name) => name !== FILE_FORMAT_SAME && ARCHIVE_STEP_FORMATS.has(name));
  if (only?.fileId === undefined || more.length > 0 || !packs) {
    return named;
  }
  const ids = lastUnpacked(messages);
  const all = ids.flatMap((id) => known.find((ref) => ref.fileId === id) ?? []);
  const isWhole = ids.length > 1 && all.length === ids.length;
  return isWhole && ids[0] === only.fileId && !singlesOut(latest.content, all) ? all : named;
}

/** What the last reply with files handed over, when it unpacked an archive. */
function lastUnpacked(messages: readonly ChatMessage[]): string[] {
  const last = [...messages]
    .reverse()
    .find((message) => metadataValue(message, DELIVERED_FILE_IDS_METADATA_KEY) !== undefined);
  const ids = metadataValue(last, DELIVERED_FILE_IDS_METADATA_KEY);
  return Array.isArray(ids) && metadataValue(last, 'archiveResult') !== undefined
    ? ids.filter((id): id is string => typeof id === 'string')
    : [];
}

function singlesOut(message: string, refs: readonly FileRef[]): boolean {
  const said = message.toLowerCase();
  const words = answerText(message).split(/[^\p{L}\p{M}\p{N}]+/u);
  return (
    SINGLES_OUT_PATTERN.test(message) ||
    refs.some(({ name }) => said.includes(name.toLowerCase())) ||
    words.some((word) => {
      const format = spokenFormatOf(word) ?? resolveFileFormat(word);
      return ANSWER_LOOKUP.ordinals.has(word) || refs.some((ref) => ref.format === format);
    })
  );
}
