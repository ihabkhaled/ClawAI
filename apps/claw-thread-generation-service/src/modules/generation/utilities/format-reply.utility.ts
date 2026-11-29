import { MARKDOWN_FENCE_LABEL } from '../constants/code-fence.constants';
import { wholeCodeFenceBody } from './whole-code-fence.utility';

/** A model sometimes wraps the whole article in one ```markdown fence; the fence is not part of the text. */
export function escapeFormatReply(markdown: string): string {
  return (wholeCodeFenceBody(markdown, MARKDOWN_FENCE_LABEL) ?? markdown).trim();
}
