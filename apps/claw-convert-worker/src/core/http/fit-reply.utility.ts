import { MAX_INPUT_NAME_LENGTH, MAX_OP_TEXT_LENGTH } from '@claw/shared-convert';
import type { FileErrorParams } from '@claw/shared-types';

import { MAX_ENDING_LENGTH } from '../constants/worker.constants';

/** Cut without leaving half a character. */
function clip(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/u, '');
}

/** A label is cut before its ending, so it still says what the file is. */
export function fitName(name: string): string {
  const dot = name.lastIndexOf('.');
  const ending = dot > 0 && name.length - dot <= MAX_ENDING_LENGTH ? name.slice(dot) : '';
  return name.length <= MAX_INPUT_NAME_LENGTH
    ? name
    : clip(name.slice(0, name.length - ending.length), MAX_INPUT_NAME_LENGTH - ending.length) +
        ending;
}

/** Words quoted from the file (a column title) can be any length; the caller refuses an overlong reply. */
export function fitParams(params: FileErrorParams): FileErrorParams {
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => [
      key,
      typeof value === 'string' ? clip(value, MAX_OP_TEXT_LENGTH) : value,
    ]),
  );
}
