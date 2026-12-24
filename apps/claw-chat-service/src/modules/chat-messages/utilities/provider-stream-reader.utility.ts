import { readCount, readNestedCount } from '@claw/shared-utilities';

import { AiReasoningVisibility, AiStreamProtocol } from '../../../common/enums';
import {
  type MutableToolCall,
  type NormalizedStreamFragment,
  type ProviderStreamFinalTimings,
  type StreamEventTranslator,
  type StreamToolCallPayload,
  type VendorToolStreamReport,
} from '../types/provider-stream.types';
import { AnthropicStreamFrameReader } from './anthropic-stream-frame.utility';
import { parseServerToolUsage } from './vendor-server-tools.utility';

// Stateful, chunk-boundary-safe reader that normalizes a provider's raw stream
// text into NormalizedStreamFragment[]. Supports the two wire formats ClawAI
// actually uses: OpenAI-compatible SSE (all cloud providers + llama.cpp) and
// Ollama native NDJSON (local + OLLAMA connector). Buffers partial lines so a
// JSON frame split across network chunks is parsed correctly.
export class ProviderStreamReader {
  private buffer = '';
  // OpenAI-SSE streams a single tool call across many frames: the id and
  // function name arrive once, then `arguments` is emitted as an arbitrarily
  // split JSON string, correlated only by `index`. Nothing downstream can use
  // a partial call, so they are merged here and released whole at the terminal
  // frame. Keyed by the provider's `index` — never by array position, which
  // is not stable across frames.
  private readonly pendingToolCalls = new Map<number, MutableToolCall>();
  private releasedToolCalls = false;
  // Anthropic's Messages stream (F093). Stateful because usage is split across
  // `message_start` and `message_delta`; unused by every other protocol.
  private readonly anthropic = new AnthropicStreamFrameReader();

  constructor(
    private readonly protocol: AiStreamProtocol,
    private readonly translateEvent?: StreamEventTranslator,
  ) {}

  push(textChunk: string): NormalizedStreamFragment[] {
    this.buffer += textChunk;
    const fragments: NormalizedStreamFragment[] = [];
    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      this.parseLine(line, fragments);
      newlineIndex = this.buffer.indexOf('\n');
    }
    return fragments;
  }

  flush(): NormalizedStreamFragment[] {
    const fragments: NormalizedStreamFragment[] = [];
    const remainder = this.buffer.trim();
    this.buffer = '';
    if (remainder.length > 0) {
      this.parseLine(remainder, fragments);
    }
    if (this.protocol === AiStreamProtocol.ANTHROPIC_SSE) {
      this.anthropic.flush(fragments);
    }
    // Safety net: a provider that ends the stream without `[DONE]` or a
    // finish_reason would otherwise strand fully-assembled tool calls in the
    // accumulator, and the run would look like an empty answer.
    this.releaseToolCalls(fragments);
    return fragments;
  }

  // Drains the accumulator into a single `tool-calls` fragment. Idempotent:
  // the terminal frame and flush() can both reach here, and emitting twice
  // would double-dispatch every tool.
  private releaseToolCalls(out: NormalizedStreamFragment[]): void {
    if (this.releasedToolCalls || this.pendingToolCalls.size === 0) {
      return;
    }
    this.releasedToolCalls = true;
    // Sorted by the provider's index so call order is deterministic and
    // matches the order the model emitted them.
    const calls = [...this.pendingToolCalls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, call]) => toStreamToolCall(call));
    this.pendingToolCalls.clear();
    out.push({ kind: 'tool-calls', calls });
  }

  private parseLine(rawLine: string, out: NormalizedStreamFragment[]): void {
    const line = rawLine.trim();
    if (line.length === 0) {
      return;
    }
    if (this.protocol === AiStreamProtocol.OPENAI_SSE) {
      this.parseOpenAiLine(line, out);
    } else if (this.protocol === AiStreamProtocol.ANTHROPIC_SSE) {
      this.parseAnthropicLine(line, out);
    } else {
      this.parseOllamaLine(line, out);
    }
  }

  // Anthropic frames carry their own `type`, so the `event:` line that names
  // it adds nothing and is skipped; only `data:` lines are read.
  private parseAnthropicLine(line: string, out: NormalizedStreamFragment[]): void {
    if (!line.startsWith('data:')) {
      return;
    }
    const frame = safeParseJson(line.slice('data:'.length).trim());
    if (frame !== null) {
      this.anthropic.read(frame, out);
    }
  }

  private parseOpenAiLine(line: string, out: NormalizedStreamFragment[]): void {
    if (line.startsWith(':')) {
      return; // SSE comment / heartbeat
    }
    if (!line.startsWith('data:')) {
      return;
    }
    const payload = line.slice('data:'.length).trim();
    if (payload === '[DONE]') {
      this.releaseToolCalls(out);
      out.push({ kind: 'done' });
      return;
    }
    const frame = safeParseJson(payload);
    if (frame === null) {
      return;
    }
    if (this.translateEvent === undefined) {
      this.emitOpenAiFrame(frame, out);
      return;
    }
    for (const chunk of this.translateEvent(frame)) {
      const translated = asRecord(chunk);
      if (translated !== null) {
        this.emitOpenAiFrame(translated, out);
      }
    }
  }

  private emitOpenAiFrame(frame: Record<string, unknown>, out: NormalizedStreamFragment[]): void {
    const choices = getArray(frame, 'choices');
    const firstChoice = choices !== null ? asRecord(choices[0]) : null;
    const delta = firstChoice !== null ? getRecord(firstChoice, 'delta') : null;
    if (delta !== null) {
      const reasoning = getString(delta, 'reasoning_content') ?? getString(delta, 'reasoning');
      if (reasoning !== undefined && reasoning.length > 0) {
        out.push({
          kind: 'reasoning',
          text: reasoning,
          visibility: AiReasoningVisibility.PROVIDER_EXPOSED,
        });
      }
      const content = getString(delta, 'content');
      if (content !== undefined && content.length > 0) {
        out.push({ kind: 'content', text: content });
      }
      this.accumulateOpenAiToolCallDeltas(delta);
    }
    const usage = getRecord(frame, 'usage');
    if (usage !== null) {
      out.push(readOpenAiStreamUsage(usage));
    }
    const finishReason = firstChoice !== null ? getString(firstChoice, 'finish_reason') : undefined;
    if (finishReason !== undefined && finishReason.length > 0) {
      // Before `done`, so a consumer that stops reading at the terminal
      // fragment still sees the calls.
      this.releaseToolCalls(out);
      out.push({ kind: 'done', finishReason });
    }
  }

  // Merges one frame's `delta.tool_calls[]` into the accumulator. Every field
  // is optional on any given frame — a provider may send `{index, id, name}`
  // with an empty `arguments`, then a dozen frames carrying only argument
  // fragments — so each is merged only when present rather than overwritten.
  private accumulateOpenAiToolCallDeltas(delta: Record<string, unknown>): void {
    const deltas = getArray(delta, 'tool_calls');
    if (deltas === null) {
      return;
    }
    for (const [position, raw] of deltas.entries()) {
      const entry = asRecord(raw);
      if (entry === null) {
        continue;
      }
      // `index` is the provider's correlation key. Some providers omit it.
      const index =
        getNumber(entry, 'index') ?? this.slotForUnindexedCall(getString(entry, 'id'), position);
      const existing = this.pendingToolCalls.get(index) ?? { name: '', argumentsText: '' };
      const id = getString(entry, 'id');
      if (id !== undefined && id.length > 0) {
        existing.id = id;
      }
      const type = getString(entry, 'type');
      if (type !== undefined && type.length > 0) {
        existing.type = type;
      }
      const fn = getRecord(entry, 'function');
      if (fn !== null) {
        const name = getString(fn, 'name');
        if (name !== undefined && name.length > 0) {
          existing.name = name;
        }
        const argumentsFragment = getString(fn, 'arguments');
        if (argumentsFragment !== undefined) {
          // Concatenated, never replaced: this is the fragmented JSON string.
          existing.argumentsText += argumentsFragment;
        }
      }
      const extraContent = getRecord(entry, 'extra_content');
      if (extraContent !== null) {
        existing.extraContent = extraContent;
      }
      this.pendingToolCalls.set(index, existing);
    }
  }

  // Gemini 3 sends each parallel call in its own delta with no `index` (live
  // 2026-11-29), so array position would merge them all into slot 0. A delta
  // with an id continues that call or starts the next one; without an id, the
  // array position is all there is.
  private slotForUnindexedCall(id: string | undefined, position: number): number {
    if (id === undefined || id.length === 0) {
      return position;
    }
    for (const [slot, call] of this.pendingToolCalls) {
      if (call.id === id) {
        return slot;
      }
    }
    return Math.max(-1, ...this.pendingToolCalls.keys()) + 1;
  }

  private parseOllamaLine(line: string, out: NormalizedStreamFragment[]): void {
    const frame = safeParseJson(line);
    if (frame === null) {
      return;
    }
    const message = getRecord(frame, 'message');
    // `/api/generate` puts the chain of thought at the top of the frame;
    // `/api/chat` (the OLLAMA connector) puts it in `message.thinking`. Reading
    // only the first meant a thinking-only chat stream folded to nothing.
    const thinking =
      getString(frame, 'thinking') ??
      (message !== null ? getString(message, 'thinking') : undefined);
    if (thinking !== undefined && thinking.length > 0) {
      out.push({
        kind: 'reasoning',
        text: thinking,
        visibility: AiReasoningVisibility.MODEL_EMITTED,
      });
    }
    const content =
      getString(frame, 'response') ??
      (message !== null ? getString(message, 'content') : undefined);
    if (content !== undefined && content.length > 0) {
      out.push({ kind: 'content', text: content });
    }
    // Native Ollama does NOT fragment tool calls — `message.tool_calls` arrives
    // complete in a single frame, with `arguments` already an object. It still
    // goes through the accumulator so release/ordering/idempotency behave
    // identically on both protocols.
    if (message !== null) {
      this.accumulateOllamaToolCalls(message);
    }
    if (getBoolean(frame, 'done') === true) {
      out.push({
        kind: 'usage',
        promptTokens: getNumber(frame, 'prompt_eval_count'),
        completionTokens: getNumber(frame, 'eval_count'),
      });
      this.releaseToolCalls(out);
      const finalTimings = extractOllamaFinalTimings(frame);
      out.push({
        kind: 'done',
        finishReason: getString(frame, 'done_reason') ?? 'stop',
        ...(finalTimings !== undefined ? { finalTimings } : {}),
      });
    }
  }

  private accumulateOllamaToolCalls(message: Record<string, unknown>): void {
    const calls = getArray(message, 'tool_calls');
    if (calls === null) {
      return;
    }
    for (const [position, raw] of calls.entries()) {
      const entry = asRecord(raw);
      const fn = entry !== null ? getRecord(entry, 'function') : null;
      const name = fn !== null ? getString(fn, 'name') : undefined;
      if (entry === null || fn === null || name === undefined) {
        continue;
      }
      // Offset so a malformed mixed stream cannot collide with an OpenAI index.
      const index = this.pendingToolCalls.size + position;
      const argumentsObject = getRecord(fn, 'arguments');
      this.pendingToolCalls.set(index, {
        ...(getString(entry, 'id') === undefined ? {} : { id: getString(entry, 'id') }),
        ...(getString(entry, 'type') === undefined ? {} : { type: getString(entry, 'type') }),
        name,
        argumentsText: '',
        argumentsObject: argumentsObject ?? {},
      });
    }
  }
}

// Emits the shape the reader's own protocol produced: a JSON string for
// OpenAI-compatible providers, an object for native Ollama. `normalizeToolCalls`
// is called with the matching dialect and already accepts both.
function toStreamToolCall(call: MutableToolCall): StreamToolCallPayload {
  return {
    ...(call.id === undefined ? {} : { id: call.id }),
    ...(call.type === undefined ? {} : { type: call.type }),
    function: {
      name: call.name,
      arguments: call.argumentsObject ?? call.argumentsText,
    },
    ...(call.extraContent === undefined ? {} : { extra_content: call.extraContent }),
  };
}

// Reads the nanosecond-precision Ollama final-frame timing fields into a
// ProviderStreamFinalTimings. Returns undefined when none of the timing
// fields are present so callers can decide whether to emit a rich metrics
// event without an extra null check on every key.
function extractOllamaFinalTimings(
  frame: Record<string, unknown>,
): ProviderStreamFinalTimings | undefined {
  const totalDurationNs = getNumber(frame, 'total_duration');
  const loadDurationNs = getNumber(frame, 'load_duration');
  const promptEvalCount = getNumber(frame, 'prompt_eval_count');
  const promptEvalDurationNs = getNumber(frame, 'prompt_eval_duration');
  const evalCount = getNumber(frame, 'eval_count');
  const evalDurationNs = getNumber(frame, 'eval_duration');
  const doneReason = getString(frame, 'done_reason');

  const timings: ProviderStreamFinalTimings = {};
  if (totalDurationNs !== undefined) {
    timings.totalDurationNs = totalDurationNs;
  }
  if (loadDurationNs !== undefined) {
    timings.loadDurationNs = loadDurationNs;
  }
  if (promptEvalCount !== undefined) {
    timings.promptEvalCount = promptEvalCount;
  }
  if (promptEvalDurationNs !== undefined) {
    timings.promptEvalDurationNs = promptEvalDurationNs;
  }
  if (evalCount !== undefined) {
    timings.evalCount = evalCount;
  }
  if (evalDurationNs !== undefined) {
    timings.evalDurationNs = evalDurationNs;
  }
  if (doneReason !== undefined) {
    timings.doneReason = doneReason;
  }

  return Object.keys(timings).length > 0 ? timings : undefined;
}

function safeParseJson(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return asRecord(parsed);
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getRecord(rec: Record<string, unknown>, key: string): Record<string, unknown> | null {
  return asRecord(Reflect.get(rec, key));
}

function getArray(rec: Record<string, unknown>, key: string): unknown[] | null {
  const value: unknown = Reflect.get(rec, key);
  return Array.isArray(value) ? value : null;
}

function getString(rec: Record<string, unknown>, key: string): string | undefined {
  const value: unknown = Reflect.get(rec, key);
  return typeof value === 'string' ? value : undefined;
}

function getNumber(rec: Record<string, unknown>, key: string): number | undefined {
  const value: unknown = Reflect.get(rec, key);
  return typeof value === 'number' ? value : undefined;
}

function getBoolean(rec: Record<string, unknown>, key: string): boolean | undefined {
  const value: unknown = Reflect.get(rec, key);
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * The usage frame, read with the same guards the buffered extractors use.
 *
 * Deliberately the shared `readCount` / `readNestedCount` from
 * `@claw/shared-utilities` rather than this file's local `getNumber`: the
 * detail blocks are exactly where OpenAI, DeepSeek and the OpenAI-compatible
 * gateways disagree, and having one reader here and another one for buffered
 * responses is how the streamed path came to bill cached input at the full rate
 * and reasoning output at nothing.
 *
 * DeepSeek names the cache hit `prompt_cache_hit_tokens` at the top level of
 * `usage` instead of nesting it; both spellings are accepted, same as
 * `extractOpenAiCompatibleUsage`.
 */
/**
 * The audio parts of the prompt (`prompt_tokens_details.audio_tokens`, and its cached share in
 * `cached_tokens_details.audio_tokens`). A part is clamped to its whole: more audio than prompt, or more cached
 * audio than the cache or the audio, would under-charge. Absent stays absent.
 */
function readStreamAudioUsage(
  record: Record<string, unknown>,
  cached: number | undefined,
): { audioPromptTokens?: number; cachedAudioPromptTokens?: number } {
  const audio = readNestedCount(record, 'prompt_tokens_details', 'audio_tokens');
  if (audio === undefined || audio <= 0) {
    return {};
  }
  const audioPromptTokens = Math.min(audio, readCount(record, 'prompt_tokens') ?? audio);
  const details = asRecord(record['prompt_tokens_details']);
  const cachedAudio = readNestedCount(details ?? {}, 'cached_tokens_details', 'audio_tokens');
  const cachedAudioPromptTokens = Math.min(cachedAudio ?? 0, cached ?? 0, audioPromptTokens);
  return {
    audioPromptTokens,
    ...(cachedAudioPromptTokens > 0 ? { cachedAudioPromptTokens } : {}),
  };
}

function readOpenAiStreamUsage(usage: Record<string, unknown>): NormalizedStreamFragment {
  // `usage` is already narrowed by the caller; re-wrapping it would only
  // reintroduce a nullable that every reader below would have to re-check.
  const record = usage;
  const cached =
    readNestedCount(record, 'prompt_tokens_details', 'cached_tokens') ??
    readCount(record, 'prompt_cache_hit_tokens');
  const reasoning = readNestedCount(record, 'completion_tokens_details', 'reasoning_tokens');
  const cacheWrite = readNestedCount(record, 'prompt_tokens_details', 'cache_write_tokens');
  return {
    ...readStreamAudioUsage(record, cached),
    ...(cacheWrite === undefined || cacheWrite <= 0
      ? {}
      : { cacheCreationPromptTokens: cacheWrite }),
    kind: 'usage',
    promptTokens: readCount(record, 'prompt_tokens'),
    completionTokens: readCount(record, 'completion_tokens'),
    totalTokens: readCount(record, 'total_tokens'),
    ...(cached === undefined ? {} : { cachedPromptTokens: cached }),
    ...(reasoning === undefined ? {} : { reasoningTokens: reasoning }),
    ...vendorToolsOfUsage(record),
  };
}

// OpenAI's and xAI's own tools: the Responses translator puts what they did on the usage chunk.
function vendorToolsOfUsage(usage: Record<string, unknown>): {
  vendorTools?: VendorToolStreamReport;
} {
  const vendorToolUsage = parseServerToolUsage(usage['server_tool_usage']);
  return vendorToolUsage === undefined ? {} : { vendorTools: { vendorToolUsage } };
}
