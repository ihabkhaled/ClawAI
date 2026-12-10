import type { OpenAiResponsesSourceBody } from '../../types/openai-responses-request.types';
import { toOpenAiResponsesRequest } from '../openai-responses-request.utility';
import { buildOpenAiToolTurnMessages } from '../provider-tool-translation.utility';

const PARAMETERS = {
  type: 'object',
  properties: { query: { type: 'string' } },
  required: [],
};

function body(overrides: Partial<OpenAiResponsesSourceBody> = {}): OpenAiResponsesSourceBody {
  return {
    model: 'gpt-6-sol',
    messages: [{ role: 'user', content: 'hi' }],
    stream: false,
    ...overrides,
  };
}

function toolSpec(name: string): NonNullable<OpenAiResponsesSourceBody['tools']>[number] {
  return {
    type: 'function',
    function: { name, description: `${name} tool`, parameters: PARAMETERS },
  };
}

describe('toOpenAiResponsesRequest', () => {
  it('translates a minimal body and turns storage off', () => {
    expect(toOpenAiResponsesRequest(body())).toEqual({
      model: 'gpt-6-sol',
      input: [{ role: 'user', content: 'hi' }],
      stream: false,
      store: false,
    });
  });

  it('keeps system and history messages in order', () => {
    const { input } = toOpenAiResponsesRequest(
      body({
        messages: [
          { role: 'system', content: 'be short' },
          { role: 'user', content: 'one' },
          { role: 'assistant', content: 'two' },
          { role: 'user', content: 'three' },
        ],
      }),
    );

    expect(input).toEqual([
      { role: 'system', content: 'be short' },
      { role: 'user', content: 'one' },
      { role: 'assistant', content: 'two' },
      { role: 'user', content: 'three' },
    ]);
  });

  it('turns text and image parts into input_text and input_image', () => {
    const { input } = toOpenAiResponsesRequest(
      body({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'what is this' },
              { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
              { type: 'image_url', image_url: { url: 'https://example.com/a.jpg' } },
            ],
          },
        ],
      }),
    );

    expect(input).toEqual([
      {
        role: 'user',
        content: [
          { type: 'input_text', text: 'what is this' },
          { type: 'input_image', image_url: 'data:image/png;base64,AAAA', detail: 'auto' },
          { type: 'input_image', image_url: 'https://example.com/a.jpg', detail: 'auto' },
        ],
      },
    ]);
  });

  it('turns a non-image data URL into input_file with a filename', () => {
    const { input } = toOpenAiResponsesRequest(
      body({
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: 'data:application/pdf;base64,JVBE' } },
            ],
          },
        ],
      }),
    );

    expect(input).toEqual([
      {
        role: 'user',
        content: [
          {
            type: 'input_file',
            filename: 'attachment.pdf',
            file_data: 'data:application/pdf;base64,JVBE',
          },
        ],
      },
    ]);
  });

  it('flattens assistant parts to a string, since input_text is refused there', () => {
    const { input } = toOpenAiResponsesRequest(
      body({
        messages: [
          {
            role: 'assistant',
            content: [
              { type: 'text', text: 'a' },
              { type: 'text', text: 'b' },
            ],
          },
        ],
      }),
    );

    expect(input).toEqual([{ role: 'assistant', content: 'a\nb' }]);
  });

  it('flattens tool specs, forces strict off and keeps tool_choice', () => {
    const result = toOpenAiResponsesRequest(
      body({
        tools: [toolSpec('web_search'), toolSpec('generate_image')],
        tool_choice: 'required',
      }),
    );

    expect(result.tools).toEqual([
      {
        type: 'function',
        name: 'web_search',
        description: 'web_search tool',
        parameters: PARAMETERS,
        strict: false,
      },
      {
        type: 'function',
        name: 'generate_image',
        description: 'generate_image tool',
        parameters: PARAMETERS,
        strict: false,
      },
    ]);
    expect(result.tool_choice).toBe('required');
  });

  it('sends neither tools nor tool_choice when the tool list is empty', () => {
    const result = toOpenAiResponsesRequest(body({ tools: [], tool_choice: 'auto' }));

    expect(result).not.toHaveProperty('tools');
    expect(result).not.toHaveProperty('tool_choice');
  });

  it('round-trips the tool loop follow-up with matching call ids and no item ids', () => {
    const toolMessages = buildOpenAiToolTurnMessages(
      [
        {
          assistantText: '',
          calls: [
            { callId: 'call_a', nativeName: 'web_search', arguments: { query: 'x' } },
            { callId: 'call_b', nativeName: 'web_search', arguments: { query: 'y' } },
          ],
          results: [
            { callId: 'call_a', content: 'first', isError: false },
            { callId: 'call_b', content: 'second', isError: true },
          ],
        },
        {
          assistantText: 'one more',
          calls: [{ callId: 'call_c', nativeName: 'web_search', arguments: {} }],
          results: [{ callId: 'call_c', content: 'third', isError: false }],
        },
      ],
      'OPENAI',
    );

    const { input } = toOpenAiResponsesRequest(
      body({ messages: [{ role: 'user', content: 'search' }, ...toolMessages] }),
    );

    expect(input).toEqual([
      { role: 'user', content: 'search' },
      { type: 'function_call', call_id: 'call_a', name: 'web_search', arguments: '{"query":"x"}' },
      { type: 'function_call', call_id: 'call_b', name: 'web_search', arguments: '{"query":"y"}' },
      { type: 'function_call_output', call_id: 'call_a', output: 'first' },
      { type: 'function_call_output', call_id: 'call_b', output: 'second' },
      { role: 'assistant', content: 'one more' },
      { type: 'function_call', call_id: 'call_c', name: 'web_search', arguments: '{}' },
      { type: 'function_call_output', call_id: 'call_c', output: 'third' },
    ]);
  });

  it('replays carried reasoning items once, before the calls', () => {
    const reasoning = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'enc' };
    const extra = { openai: { reasoning_items: [reasoning] } };

    const { input } = toOpenAiResponsesRequest(
      body({
        messages: [
          {
            role: 'assistant',
            content: '',
            tool_calls: [
              { id: 'call_a', function: { name: 'f', arguments: '{}' }, extra_content: extra },
              { id: 'call_b', function: { name: 'f', arguments: '{}' }, extra_content: extra },
            ],
          },
        ],
      }),
    );

    expect(input).toEqual([
      reasoning,
      { type: 'function_call', call_id: 'call_a', name: 'f', arguments: '{}' },
      { type: 'function_call', call_id: 'call_b', name: 'f', arguments: '{}' },
    ]);
  });

  it.each([
    ['no encrypted content', { openai: { reasoning_items: [{ type: 'reasoning', id: 'rs_1' }] } }],
    ['another type', { openai: { reasoning_items: [{ type: 'message', id: 'm' }] } }],
    ['not a list', { openai: { reasoning_items: 'x' } }],
    ["another provider's data", { google: { thought_signature: 's' } }],
  ])('ignores extra_content with %s', (_label, extra) => {
    const { input } = toOpenAiResponsesRequest(
      body({
        messages: [
          {
            role: 'assistant',
            content: '',
            tool_calls: [
              { id: 'call_a', function: { name: 'f', arguments: '{}' }, extra_content: extra },
            ],
          },
        ],
      }),
    );

    expect(input).toEqual([
      { type: 'function_call', call_id: 'call_a', name: 'f', arguments: '{}' },
    ]);
  });

  it.each([
    [{ max_completion_tokens: 4000 }, 4000],
    [{ max_tokens: 900 }, 900],
    [{ max_completion_tokens: 5 }, 16],
  ])('maps the output cap %j', (cap, expected) => {
    const result = toOpenAiResponsesRequest(body(cap));

    expect(result.max_output_tokens).toBe(expected);
    expect(result).not.toHaveProperty('max_tokens');
    expect(result).not.toHaveProperty('max_completion_tokens');
  });

  it.each([[{ reasoning_effort: 'high' }], [{ reasoning: { effort: 'high' } }]])(
    'nests the reasoning effort from %j',
    (effort) => {
      const result = toOpenAiResponsesRequest(body(effort));

      expect(result.reasoning).toEqual({ effort: 'high' });
      expect(result).not.toHaveProperty('reasoning_effort');
    },
  );

  it('moves a json_schema response_format under text.format', () => {
    const result = toOpenAiResponsesRequest(
      body({
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'answer', schema: PARAMETERS, strict: true },
        },
      }),
    );

    expect(result.text).toEqual({
      format: { type: 'json_schema', name: 'answer', schema: PARAMETERS, strict: true },
    });
    expect(result).not.toHaveProperty('response_format');
  });

  it('keeps a json_object response_format', () => {
    const result = toOpenAiResponsesRequest(body({ response_format: { type: 'json_object' } }));

    expect(result.text).toEqual({ format: { type: 'json_object' } });
  });

  it('passes stream, temperature and service_tier, and drops stream_options', () => {
    const result = toOpenAiResponsesRequest(
      body({
        stream: true,
        stream_options: { include_usage: true },
        temperature: 0,
        service_tier: 'priority',
      }),
    );

    expect(result.stream).toBe(true);
    expect(result.temperature).toBe(0);
    expect(result.service_tier).toBe('priority');
    expect(result).not.toHaveProperty('stream_options');
    expect(result).not.toHaveProperty('messages');
  });

  it('does not change the body it was given', () => {
    const source = body({ tools: [toolSpec('web_search')], max_completion_tokens: 100 });
    const copy = structuredClone(source);

    toOpenAiResponsesRequest(source);

    expect(source).toEqual(copy);
  });
});
