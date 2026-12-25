import { isPlainRecord } from '../../../common/utilities/is-plain-record.utility';

/**
 * True when the server marks a tool as not for the model: `_meta.ui.visibility` (MCP Apps) is present and
 * does not name "model". Such a tool is a callback of the server's own widget. A mark that is not a list
 * cannot be read, so it hides the tool too. No mark at all means the model may see it.
 */
export function isWidgetOnlyTool(raw: unknown): boolean {
  if (!isPlainRecord(raw)) return false;
  const meta = raw['_meta'];
  const ui = isPlainRecord(meta) ? meta['ui'] : undefined;
  const visibility = isPlainRecord(ui) ? ui['visibility'] : undefined;
  return visibility === undefined
    ? false
    : !Array.isArray(visibility) || !visibility.includes('model');
}
