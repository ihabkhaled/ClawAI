import {
  ANTHROPIC_PROVIDER,
  GEMINI_PROVIDER,
  LLAMACPP_CONNECTOR_PROVIDER,
  LLAMACPP_PROVIDER,
} from '../../../common/constants';
import { OPENAI_PROVIDER } from './openai-request-shape.constants';
import { GROK_PROVIDER } from './vendor-server-tools.constants';

export const RUNTIME_V2_MODEL_PREVIEW_EVENT = 'model.preview';

// invariant(protocol): the lanes whose stream reports the same usage a buffered reply does (`include_usage`, or the
// Messages usage events). A lane that is not here stays buffered, so its bill cannot change.
export const ANSWER_PREVIEW_PROVIDERS: ReadonlySet<string> = new Set([
  OPENAI_PROVIDER,
  ANTHROPIC_PROVIDER,
  'DEEPSEEK',
  GROK_PROVIDER,
  GEMINI_PROVIDER,
  LLAMACPP_PROVIDER,
  LLAMACPP_CONNECTOR_PROVIDER,
]);

// invariant(protocol): where a tool request or hidden reasoning written as text may start. Deliberately broad: a
// preview cut too early costs nothing, a leaked argument can be a file's content. No nested repetition, so linear.
export const ANSWER_PREVIEW_STOP_PATTERN =
  /<\s*\/?(?:tool|think|reason|function|invoke|arg_)|<[|｜]|\[\s*tool[_ ]?call|tool[_-]?name|tool_calls|functools|to=functions|\{\s*"|^[ \t>]*(?:\{|\[\s*\{)/imu;

// invariant(protocol): characters kept back so a marker split across frames is seen before any of it is shown.
export const ANSWER_PREVIEW_HOLDBACK_CHARS = 32;

// invariant(security): the most text one call may preview; a client accepts 64 KiB per turn, and the scan is
// over the whole text each time.
export const ANSWER_PREVIEW_MAX_CHARS = 16_000;
