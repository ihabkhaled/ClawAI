import { JSON_FENCE_LABEL } from '../constants/code-fence.constants';
import { wholeCodeFenceBody } from './whole-code-fence.utility';

// Models often wrap an otherwise valid JSON answer in a ```json fence.
export function stripCodeFence(content: string): string {
  return wholeCodeFenceBody(content, JSON_FENCE_LABEL) ?? content;
}
