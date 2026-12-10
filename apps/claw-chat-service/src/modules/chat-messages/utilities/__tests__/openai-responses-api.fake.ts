/**
 * A strict stand-in for OpenAI's `POST /v1/responses`, written from the API reference
 * (developers.openai.com/api/reference/resources/responses and the function-calling and
 * reasoning guides, read 2026-12-10), NOT from our translators. A body OpenAI would refuse
 * is refused here with the same error envelope, so a translator that leaks a Chat
 * Completions field fails the spec instead of failing in production.
 *
 * Not from the reference, but from OpenAI's observed behaviour: the temperature refusal on
 * reasoning models, the 64-character name / call_id limits, and the unpaired call messages.
 */

export type FakeError = {
  error: { message: string; type: string; param: string | null; code: string | null };
};

export type FakeTurn =
  | { kind: 'tools'; calls: Array<{ name: string; arguments: string }>; preamble?: string }
  | { kind: 'text'; text: string }
  | { kind: 'incomplete'; text: string }
  | { kind: 'failed'; code: string; message: string }
  | { kind: 'stream-error'; code: string; message: string };

export type FakeReply =
  | { status: 200; json: Record<string, unknown>; sse?: undefined }
  | { status: 200; sse: string; json?: undefined }
  | { status: 400 | 404; json: FakeError; sse?: undefined };

export const FAKE_USAGE = {
  input_tokens: 1200,
  input_tokens_details: { cached_tokens: 1024, cache_write_tokens: 0 },
  output_tokens: 90,
  output_tokens_details: { reasoning_tokens: 64 },
  total_tokens: 1290,
};

const TOP_LEVEL = new Set([
  'background',
  'context_management',
  'conversation',
  'include',
  'input',
  'instructions',
  'max_output_tokens',
  'max_tool_calls',
  'metadata',
  'model',
  'parallel_tool_calls',
  'previous_response_id',
  'prompt',
  'prompt_cache_key',
  'prompt_cache_options',
  'prompt_cache_retention',
  'reasoning',
  'safety_identifier',
  'service_tier',
  'store',
  'stream',
  'stream_options',
  'temperature',
  'text',
  'tool_choice',
  'tools',
  'top_logprobs',
  'top_p',
  'truncation',
  'user',
]);

// Chat Completions names and where the Responses API moved them.
const MOVED = new Map([
  ['messages', 'input'],
  ['max_tokens', 'max_output_tokens'],
  ['max_completion_tokens', 'max_output_tokens'],
  ['reasoning_effort', 'reasoning.effort'],
  ['response_format', 'text.format'],
]);

const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const SERVICE_TIERS = ['auto', 'default', 'flex', 'priority', 'scale'];
const NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/u;

class Refusal extends Error {
  constructor(
    message: string,
    readonly param: string | null,
    readonly code: string,
    readonly status: 400 | 404 = 400,
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown, param: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Refusal(`Invalid type for '${param}': expected an object.`, param, 'invalid_type');
  }
  return value;
}

function string(value: unknown, param: string): string {
  if (value === undefined) {
    throw new Refusal(
      `Missing required parameter: '${param}'.`,
      param,
      'missing_required_parameter',
    );
  }
  if (typeof value !== 'string') {
    throw new Refusal(`Invalid type for '${param}': expected a string.`, param, 'invalid_type');
  }
  return value;
}

function onlyKeys(value: Record<string, unknown>, allowed: string[], param: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new Refusal(
        `Unknown parameter: '${param}.${key}'.`,
        `${param}.${key}`,
        'unknown_parameter',
      );
    }
  }
}

function oneOf(value: unknown, allowed: string[], param: string): string {
  const text = string(value, param);
  if (!allowed.includes(text)) {
    throw new Refusal(
      `Invalid value: '${text}'. Supported values are: ${allowed.join(', ')}.`,
      param,
      'invalid_value',
    );
  }
  return text;
}

function checkContentPart(raw: unknown, role: string, param: string): void {
  const part = record(raw, param);
  if (role === 'assistant') {
    const type = oneOf(part['type'], ['output_text', 'refusal'], `${param}.type`);
    string(type === 'refusal' ? part['refusal'] : part['text'], `${param}.text`);
    return;
  }
  const type = oneOf(part['type'], ['input_text', 'input_image', 'input_file'], `${param}.type`);
  if (type === 'input_text') {
    onlyKeys(part, ['type', 'text', 'prompt_cache_breakpoint'], param);
    string(part['text'], `${param}.text`);
    return;
  }
  if (type === 'input_image') {
    onlyKeys(part, ['type', 'image_url', 'file_id', 'detail', 'prompt_cache_breakpoint'], param);
    if (part['file_id'] === undefined) {
      // A string here, not Chat Completions' `{ url }` object.
      string(part['image_url'], `${param}.image_url`);
    }
    if (part['detail'] !== undefined) {
      oneOf(part['detail'], ['low', 'high', 'auto', 'original'], `${param}.detail`);
    }
    return;
  }
  onlyKeys(
    part,
    ['type', 'file_data', 'file_id', 'file_url', 'filename', 'detail', 'prompt_cache_breakpoint'],
    param,
  );
  if ((part['file_data'] ?? part['file_id'] ?? part['file_url']) === undefined) {
    throw new Refusal(
      `Missing required parameter: '${param}.file_data'.`,
      param,
      'missing_required_parameter',
    );
  }
}

function checkMessage(item: Record<string, unknown>, param: string): void {
  onlyKeys(item, ['type', 'role', 'content', 'id', 'status', 'phase'], param);
  const role = oneOf(item['role'], ['user', 'assistant', 'system', 'developer'], `${param}.role`);
  const content = item['content'];
  if (typeof content === 'string') {
    return;
  }
  if (!Array.isArray(content)) {
    throw new Refusal(
      `Invalid type for '${param}.content': expected a string or an array.`,
      `${param}.content`,
      'invalid_type',
    );
  }
  for (const [i, part] of content.entries())
    checkContentPart(part, role, `${param}.content[${String(i)}]`);
}

function checkCallId(value: unknown, param: string): string {
  const callId = string(value, param);
  if (callId.length === 0 || callId.length > 64) {
    throw new Refusal(`Invalid '${param}': must be 1 to 64 characters.`, param, 'invalid_value');
  }
  return callId;
}

function checkInput(input: unknown, issued: Map<string, string>): void {
  if (typeof input === 'string') {
    return;
  }
  if (!Array.isArray(input) || input.length === 0) {
    throw new Refusal(
      "Missing required parameter: 'input'.",
      'input',
      'missing_required_parameter',
    );
  }
  const open = new Set<string>();
  const reasoningSeen = new Set<string>();
  for (const [i, raw] of input.entries()) {
    const param = `input[${String(i)}]`;
    const item = record(raw, param);
    switch (item['type']) {
      case undefined:
      case 'message':
        checkMessage(item, param);
        continue;
      case 'function_call': {
        onlyKeys(
          item,
          ['type', 'call_id', 'name', 'arguments', 'id', 'status', 'namespace', 'caller', 'async'],
          param,
        );
        const callId = checkCallId(item['call_id'], `${param}.call_id`);
        if (!NAME_PATTERN.test(string(item['name'], `${param}.name`))) {
          throw new Refusal(`Invalid '${param}.name'.`, `${param}.name`, 'invalid_value');
        }
        string(item['arguments'], `${param}.arguments`);
        const id = item['id'];
        if (id !== undefined) {
          if (!string(id, `${param}.id`).startsWith('fc')) {
            throw new Refusal(
              `Invalid '${param}.id': '${String(id)}'. Expected an ID that begins with 'fc'.`,
              `${param}.id`,
              'invalid_value',
            );
          }
          const needs = issued.get(String(id));
          if (needs !== undefined && !reasoningSeen.has(needs)) {
            throw new Refusal(
              `Item '${String(id)}' of type 'function_call' was provided without its required 'reasoning' item: '${needs}'.`,
              'input',
              'invalid_request_error',
            );
          }
        }
        open.add(callId);
        continue;
      }
      case 'function_call_output': {
        onlyKeys(item, ['type', 'call_id', 'output', 'id', 'status', 'caller', 'name'], param);
        const callId = checkCallId(item['call_id'], `${param}.call_id`);
        if (!open.delete(callId)) {
          throw new Refusal(
            `No tool call found for function call output with call_id ${callId}.`,
            'input',
            'invalid_request_error',
          );
        }
        const output = item['output'];
        if (Array.isArray(output)) {
          for (const [j, part] of output.entries())
            checkContentPart(part, 'user', `${param}.output[${String(j)}]`);
          continue;
        }
        string(output, `${param}.output`);
        continue;
      }
      case 'reasoning': {
        onlyKeys(item, ['type', 'id', 'summary', 'content', 'encrypted_content', 'status'], param);
        const id = string(item['id'], `${param}.id`);
        if (!Array.isArray(item['summary'])) {
          throw new Refusal(
            `Missing required parameter: '${param}.summary'.`,
            `${param}.summary`,
            'missing_required_parameter',
          );
        }
        // Nothing is stored with `store: false`, so the id alone points at nothing.
        if (typeof item['encrypted_content'] !== 'string') {
          throw new Refusal(
            `Item with id '${id}' not found. Items are not persisted when \`store\` is set to false.`,
            'input',
            'invalid_request_error',
            404,
          );
        }
        reasoningSeen.add(id);
        continue;
      }
      default:
        throw new Refusal(
          `Invalid value: '${String(item['type'])}' for '${param}.type'.`,
          `${param}.type`,
          'invalid_value',
        );
    }
  }
  const [unanswered] = open;
  if (unanswered !== undefined) {
    throw new Refusal(
      `No tool output found for function call ${unanswered}.`,
      'input',
      'invalid_request_error',
    );
  }
}

function checkStrictSchema(schema: unknown, name: string): void {
  if (!isRecord(schema)) {
    return;
  }
  const properties = schema['properties'];
  if (schema['type'] === 'object' || properties !== undefined) {
    const keys = isRecord(properties) ? Object.keys(properties) : [];
    const required = Array.isArray(schema['required']) ? schema['required'] : [];
    if (schema['additionalProperties'] !== false || keys.some((key) => !required.includes(key))) {
      throw new Refusal(
        `Invalid schema for function '${name}': strict mode needs 'additionalProperties': false and every property in 'required'.`,
        'tools',
        'invalid_function_parameters',
      );
    }
    if (isRecord(properties)) {
      for (const child of Object.values(properties)) checkStrictSchema(child, name);
    }
  }
  checkStrictSchema(schema['items'], name);
}

function checkTools(tools: unknown): string[] {
  if (!Array.isArray(tools)) {
    throw new Refusal("Invalid type for 'tools': expected an array.", 'tools', 'invalid_type');
  }
  return tools.map((raw, i) => {
    const param = `tools[${String(i)}]`;
    const tool = record(raw, param);
    oneOf(tool['type'], ['function'], `${param}.type`);
    // Flat: `name` beside `type`. Chat Completions' nested `function` object is refused.
    const name = string(tool['name'], `${param}.name`);
    onlyKeys(
      tool,
      [
        'type',
        'name',
        'description',
        'parameters',
        'strict',
        'defer_loading',
        'output_schema',
        'allowed_callers',
        'async',
      ],
      param,
    );
    if (!NAME_PATTERN.test(name)) {
      throw new Refusal(`Invalid '${param}.name'.`, `${param}.name`, 'invalid_value');
    }
    const parameters = record(tool['parameters'], `${param}.parameters`);
    if (parameters['type'] !== 'object') {
      throw new Refusal(
        `Invalid schema for function '${name}': schema must be a JSON Schema of 'type: "object"'.`,
        `${param}.parameters`,
        'invalid_function_parameters',
      );
    }
    if (tool['strict'] === true) {
      checkStrictSchema(parameters, name);
    }
    return name;
  });
}

function checkToolChoice(choice: unknown, toolNames: string[]): void {
  if (typeof choice === 'string') {
    oneOf(choice, ['none', 'auto', 'required'], 'tool_choice');
    return;
  }
  const value = record(choice, 'tool_choice');
  oneOf(value['type'], ['function'], 'tool_choice.type');
  const name = string(value['name'], 'tool_choice.name');
  onlyKeys(value, ['type', 'name'], 'tool_choice');
  if (!toolNames.includes(name)) {
    throw new Refusal(
      `Tool choice '${name}' not found in 'tools'.`,
      'tool_choice',
      'invalid_value',
    );
  }
}

function checkText(value: unknown): void {
  const text = record(value, 'text');
  onlyKeys(text, ['format', 'verbosity'], 'text');
  if (text['format'] === undefined) {
    return;
  }
  const format = record(text['format'], 'text.format');
  const type = oneOf(format['type'], ['text', 'json_object', 'json_schema'], 'text.format.type');
  if (type === 'json_schema') {
    string(format['name'], 'text.format.name');
    record(format['schema'], 'text.format.schema');
    onlyKeys(format, ['type', 'name', 'schema', 'strict', 'description'], 'text.format');
  }
}

function checkReasoning(value: unknown, model: string): string | undefined {
  const reasoning = record(value, 'reasoning');
  onlyKeys(reasoning, ['effort', 'summary', 'context', 'mode', 'generate_summary'], 'reasoning');
  if (reasoning['effort'] === undefined) {
    return undefined;
  }
  const effort = oneOf(reasoning['effort'], EFFORTS, 'reasoning.effort');
  if (model.startsWith('gpt-6') && (effort === 'none' || effort === 'minimal')) {
    throw new Refusal(
      `Unsupported value: 'reasoning.effort' does not support '${effort}' with this model.`,
      'reasoning.effort',
      'unsupported_value',
    );
  }
  return effort;
}

function validate(body: Record<string, unknown>, issued: Map<string, string>): void {
  for (const key of Object.keys(body)) {
    const moved = MOVED.get(key);
    if (moved !== undefined) {
      throw new Refusal(
        `Unsupported parameter: '${key}'. In the Responses API, this parameter has moved to '${moved}'.`,
        key,
        'unsupported_parameter',
      );
    }
    if (!TOP_LEVEL.has(key)) {
      throw new Refusal(`Unknown parameter: '${key}'.`, key, 'unknown_parameter');
    }
  }
  const model = string(body['model'], 'model');
  checkInput(body['input'], issued);
  const toolNames = body['tools'] === undefined ? [] : checkTools(body['tools']);
  if (body['tool_choice'] !== undefined) {
    checkToolChoice(body['tool_choice'], toolNames);
  }
  const effort =
    body['reasoning'] === undefined ? undefined : checkReasoning(body['reasoning'], model);
  const cap = body['max_output_tokens'];
  if (cap !== undefined && (!Number.isInteger(cap) || Number(cap) < 16)) {
    throw new Refusal(
      "Invalid 'max_output_tokens': integer below minimum value. Expected a value >= 16.",
      'max_output_tokens',
      'integer_below_min_value',
    );
  }
  const temperature = body['temperature'];
  if (temperature !== undefined && temperature !== 1 && effort !== 'none') {
    throw new Refusal(
      "Unsupported parameter: 'temperature' is not supported with this model.",
      'temperature',
      'unsupported_parameter',
    );
  }
  const flags = ['stream', 'store', 'parallel_tool_calls'];
  for (const [flag, value] of Object.entries(body)) {
    if (flags.includes(flag) && typeof value !== 'boolean') {
      throw new Refusal(`Invalid type for '${flag}'.`, flag, 'invalid_type');
    }
  }
  if (body['stream_options'] !== undefined) {
    if (body['stream'] !== true) {
      throw new Refusal(
        "'stream_options' is only allowed when 'stream' is true.",
        'stream_options',
        'invalid_value',
      );
    }
    // `include_usage` does not exist here: usage is always on the final event.
    onlyKeys(
      record(body['stream_options'], 'stream_options'),
      ['include_obfuscation'],
      'stream_options',
    );
  }
  if (body['text'] !== undefined) {
    checkText(body['text']);
  }
  if (body['service_tier'] !== undefined) {
    oneOf(body['service_tier'], SERVICE_TIERS, 'service_tier');
  }
}

export class FakeOpenAiResponsesApi {
  /** Every body received, as it would arrive over the wire. */
  readonly requests: Array<Record<string, unknown>> = [];
  private readonly turns: FakeTurn[];
  /** function_call item id -> the reasoning item id it was produced with. */
  private readonly issued = new Map<string, string>();
  private count = 0;

  constructor(turns: FakeTurn[]) {
    this.turns = [...turns];
  }

  create(body: unknown): FakeReply {
    const wire = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    this.requests.push(wire);
    try {
      validate(wire, this.issued);
    } catch (error: unknown) {
      if (!(error instanceof Refusal)) {
        throw error;
      }
      return {
        status: error.status,
        json: {
          error: {
            message: error.message,
            type: 'invalid_request_error',
            param: error.param,
            code: error.code,
          },
        },
      };
    }
    const turn = this.turns.shift();
    if (turn === undefined) {
      throw new Error('FakeOpenAiResponsesApi: no scripted turn left');
    }
    this.count += 1;
    const response = this.buildResponse(turn, String(wire['model']));
    return wire['stream'] === true
      ? { status: 200, sse: toSse(turn, response) }
      : { status: 200, json: response };
  }

  private buildResponse(turn: FakeTurn, model: string): Record<string, unknown> {
    const n = String(this.count);
    const reasoningId = `rs_${n}`;
    const output: Array<Record<string, unknown>> = [
      { id: reasoningId, type: 'reasoning', summary: [], encrypted_content: `gAAAA-${n}` },
    ];
    const message = (text: string, status: string): Record<string, unknown> => ({
      id: `msg_${n}`,
      type: 'message',
      role: 'assistant',
      status,
      content: [{ type: 'output_text', text, annotations: [], logprobs: [] }],
    });
    if (turn.kind === 'text') {
      output.push(message(turn.text, 'completed'));
    }
    if (turn.kind === 'incomplete') {
      output.push(message(turn.text, 'incomplete'));
    }
    if (turn.kind === 'tools') {
      if (turn.preamble !== undefined) {
        output.push(message(turn.preamble, 'completed'));
      }
      for (const [i, call] of turn.calls.entries()) {
        const id = `fc_${n}_${String(i)}`;
        this.issued.set(id, reasoningId);
        output.push({
          id,
          type: 'function_call',
          status: 'completed',
          call_id: `call_${n}_${String(i)}`,
          name: call.name,
          arguments: call.arguments,
        });
      }
    }
    let status = 'completed';
    if (turn.kind === 'incomplete' || turn.kind === 'failed') {
      status = turn.kind;
    }
    return {
      id: `resp_${n}`,
      object: 'response',
      created_at: 1_797_000_000,
      status,
      error: turn.kind === 'failed' ? { code: turn.code, message: turn.message } : null,
      incomplete_details: turn.kind === 'incomplete' ? { reason: 'max_output_tokens' } : null,
      model,
      output: turn.kind === 'failed' ? [] : output,
      usage: turn.kind === 'failed' ? null : FAKE_USAGE,
    };
  }
}

function halves(text: string): string[] {
  const middle = Math.ceil(text.length / 2);
  return [text.slice(0, middle), text.slice(middle)].filter((piece) => piece.length > 0);
}

function itemEvents(item: Record<string, unknown>, index: number): Array<Record<string, unknown>> {
  const at = { output_index: index, item_id: item['id'] };
  const events: Array<Record<string, unknown>> = [];
  if (item['type'] === 'function_call') {
    const full = String(item['arguments']);
    events.push({
      type: 'response.output_item.added',
      output_index: index,
      item: { ...item, status: 'in_progress', arguments: '' },
    });
    for (const delta of halves(full)) {
      events.push({ type: 'response.function_call_arguments.delta', ...at, delta });
    }
    events.push({
      type: 'response.function_call_arguments.done',
      ...at,
      name: item['name'],
      arguments: full,
    });
  } else if (item['type'] === 'message') {
    const [part] = item['content'] as Array<{ text: string }>;
    const text = part?.text ?? '';
    const inPart = { ...at, content_index: 0 };
    events.push(
      {
        type: 'response.output_item.added',
        output_index: index,
        item: { ...item, status: 'in_progress', content: [] },
      },
      {
        type: 'response.content_part.added',
        ...inPart,
        part: { type: 'output_text', text: '', annotations: [] },
      },
    );
    for (const delta of halves(text)) {
      events.push({ type: 'response.output_text.delta', ...inPart, delta, logprobs: [] });
    }
    events.push(
      { type: 'response.output_text.done', ...inPart, text, logprobs: [] },
      { type: 'response.content_part.done', ...inPart, part },
    );
  } else {
    events.push({
      type: 'response.output_item.added',
      output_index: index,
      item: { id: item['id'], type: 'reasoning', summary: [] },
    });
  }
  events.push({ type: 'response.output_item.done', output_index: index, item });
  return events;
}

/** The wire stream: `event:` + `data:` pairs, no `[DONE]` sentinel. */
function toSse(turn: FakeTurn, response: Record<string, unknown>): string {
  const started = { ...response, status: 'in_progress', output: [], usage: null, error: null };
  const events: Array<Record<string, unknown>> = [
    { type: 'response.created', response: started },
    { type: 'response.in_progress', response: started },
  ];
  if (turn.kind === 'stream-error') {
    events.push({ type: 'error', code: turn.code, message: turn.message, param: null });
  } else {
    for (const [i, item] of (response['output'] as Array<Record<string, unknown>>).entries())
      events.push(...itemEvents(item, i));
    events.push({ type: `response.${String(response['status'])}`, response });
  }
  return events
    .map(
      (event, i) =>
        `event: ${String(event['type'])}\ndata: ${JSON.stringify({ ...event, sequence_number: i })}\n\n`,
    )
    .join('');
}
