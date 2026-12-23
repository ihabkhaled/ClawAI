import { FileAction, FileInputFamily, type FileOp, FileOpType } from '@claw/shared-types';

import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import {
  FILE_OUTPUT_WORDS,
  LANGUAGE_TAG_MAX_CHARS,
  RENDER_NAME_BASE_MAX_CHARS,
} from '../constants/file-output-names.constants';
import type { FileRef } from '../types/file-turn.types';
import { familyOfRef } from './file-format.utility';

/**
 * The name of a file made from several files, or undefined when the file keeps the name of its one source or
 * the converter names it: a joined file is "merged", a pack of files is "archive", in the language of the chat.
 */
export function manyFilesName(
  action: FileAction,
  ops: readonly Pick<FileOp, 'type'>[],
  refs: readonly FileRef[],
  locale: ConfirmationLocale,
): string | undefined {
  if (refs.length < 2) {
    return undefined;
  }
  const words: { merged: string; archive: string } = Reflect.get(FILE_OUTPUT_WORDS, locale);
  if (ops.some((op) => op.type === FileOpType.MERGE)) {
    return words.merged;
  }
  const isPack =
    action === FileAction.ARCHIVE &&
    refs.every((ref) => familyOfRef(ref) !== FileInputFamily.ARCHIVE);
  return isPack ? words.archive : undefined;
}

/**
 * The name given to the renderer: the file's own, kept inside the 255 characters it accepts. A translation adds
 * its language, so "stock-table" and "stock-table-ar" are told apart at a glance.
 */
export function renderedName(base: string, targetLanguage?: string): string {
  const capped = [...base].slice(0, RENDER_NAME_BASE_MAX_CHARS).join('');
  const tag = (targetLanguage ?? '').replaceAll(/[^A-Za-z0-9-]/gu, '');
  const hasTag = tag !== '' && tag.length <= LANGUAGE_TAG_MAX_CHARS;
  return capped === '' || !hasTag ? capped : `${capped}-${tag}`;
}
