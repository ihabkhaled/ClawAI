import { isPlainRecord } from '../../../common/utilities/is-plain-record.utility';
import { type ToolHints } from '../types/tool-risk.types';

/** The `annotations` hints a server attached to each tool, by tool name. Anything malformed is ignored. */
export function extractToolHints(rawTools: readonly unknown[]): Map<string, ToolHints> {
  const hints = new Map<string, ToolHints>();
  for (const raw of rawTools) {
    if (!isPlainRecord(raw)) continue;
    const name = raw['name'];
    const annotations = raw['annotations'];
    if (typeof name !== 'string' || !isPlainRecord(annotations)) continue;
    hints.set(name, {
      destructiveHint: annotations['destructiveHint'] === true,
      readOnlyHint: annotations['readOnlyHint'] === true,
    });
  }
  return hints;
}
