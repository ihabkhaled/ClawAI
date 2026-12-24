import { RUNTIME_V2_WORKSPACE_CONTEXT_WINDOW_SHARE } from '../constants/runtime-v2.constants';
import {
  WORKSPACE_CONTEXT_CLOSING_TAG,
  WORKSPACE_CONTEXT_CLOSING_TAG_BARE,
  WORKSPACE_CONTEXT_CLOSING_TAG_DEFANGED,
  WORKSPACE_CONTEXT_CUT_NOTE,
  WORKSPACE_CONTEXT_OPENING_TAG,
  WORKSPACE_CONTEXT_OPENING_TAG_BARE,
  WORKSPACE_CONTEXT_OPENING_TAG_DEFANGED,
  WORKSPACE_CONTEXT_TAG,
  WORKSPACE_CONTEXT_UNTRUSTED_INSTRUCTION,
} from '../constants/runtime-v2-workspace-context.constants';
import { defangFenceTags, fenceUntrusted, sanitizeUntrustedText } from './untrusted-fence.utility';
import type { FencedWorkspaceContext } from '../types/runtime-v2-workspace-context.types';
import { estimateTokensFromText } from './token-estimator.utility';

/** Sanitises the text and defangs every spelling of the tag, so the text can neither close nor forge the fence. */
function safeBody(text: string): string {
  return defangFenceTags(sanitizeUntrustedText(text), [
    [WORKSPACE_CONTEXT_CLOSING_TAG, WORKSPACE_CONTEXT_CLOSING_TAG_DEFANGED],
    [WORKSPACE_CONTEXT_CLOSING_TAG_BARE, WORKSPACE_CONTEXT_CLOSING_TAG_DEFANGED],
    [WORKSPACE_CONTEXT_OPENING_TAG, WORKSPACE_CONTEXT_OPENING_TAG_DEFANGED],
    [WORKSPACE_CONTEXT_OPENING_TAG_BARE, WORKSPACE_CONTEXT_OPENING_TAG_DEFANGED],
  ]);
}

function render(body: string): string {
  return `${WORKSPACE_CONTEXT_UNTRUSTED_INSTRUCTION}\n${fenceUntrusted({
    tag: WORKSPACE_CONTEXT_TAG,
    attributes: [],
    body,
  })}`;
}

/**
 * The workspace context as a model is shown it, fitted to the room the window leaves.
 *
 * `availableInputTokens` is the input room after the answer's reserve. The context may take
 * RUNTIME_V2_WORKSPACE_CONTEXT_WINDOW_SHARE of it; a longer one is cut with a visible note inside the fence. The
 * fence is rebuilt after the cut, so a cut can never leave it open.
 */
export function fenceWorkspaceContext(
  context: string,
  availableInputTokens: number,
): FencedWorkspaceContext {
  const body = safeBody(context);
  const whole = render(body);
  const allowed = Math.max(
    0,
    Math.floor(availableInputTokens * RUNTIME_V2_WORKSPACE_CONTEXT_WINDOW_SHARE),
  );
  const wholeTokens = estimateTokensFromText(whole);
  if (wholeTokens <= allowed) return { block: whole, tokens: wholeTokens, cut: false };
  const note = WORKSPACE_CONTEXT_CUT_NOTE.replace('{total}', String(body.length));
  const frame = estimateTokensFromText(render(note.replace('{kept}', String(body.length))));
  const room = Math.max(0, (allowed - frame) * 4);
  const kept = body.slice(0, room);
  const block = render(`${kept}\n${note.replace('{kept}', String(kept.length))}`);
  return { block, tokens: estimateTokensFromText(block), cut: true };
}
