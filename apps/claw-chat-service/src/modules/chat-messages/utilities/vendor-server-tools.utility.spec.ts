import { describe, expect, it } from 'vitest';

import type { OpenAiChatRequest } from '../types/execution.types';
import type { VendorServerTools } from '../types/vendor-server-tools.types';
import { fromOpenAiResponsesResponse } from './openai-responses-response.utility';
import { toOpenAiResponsesRequest } from './openai-responses-request.utility';
import { needsOpenAiResponsesApi } from './openai-responses-route.utility';
import { createOpenAiResponsesStreamTranslator } from './openai-responses-stream.utility';
import { openAiStreamTarget } from './openai-responses-stream-target.utility';
import { readVendorServerToolUsage } from './vendor-server-tools.utility';

const body: OpenAiChatRequest = {
  model: 'gpt-5.5',
  messages: [{ role: 'user', content: 'news today' }],
  stream: false,
  reasoning_effort: 'low',
  service_tier: 'auto',
};

const openAiTools: VendorServerTools = {
  vendor: 'OPENAI',
  spec: {
    webSearch: {
      maxCalls: 3,
      contextSize: 'low',
      allowedDomains: ['https://Example.com/page', 'example.com', ' '],
    },
    codeExecution: { maxCalls: 2 },
  },
};

const grokTools: VendorServerTools = {
  vendor: 'GROK',
  spec: {
    webSearch: {
      maxCalls: 3,
      allowedDomains: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com'],
      blockedDomains: ['x.com'],
    },
    codeExecution: { maxCalls: 1 },
  },
};

const output = [
  { type: 'web_search_call', id: 'ws_1', status: 'completed', action: { type: 'search' } },
  { type: 'code_interpreter_call', id: 'ci_1' },
  {
    type: 'message',
    content: [
      {
        type: 'output_text',
        text: 'Answer',
        annotations: [
          {
            type: 'url_citation',
            url: 'https://news.example/a',
            title: 'A',
            start_index: 0,
            end_index: 3,
          },
          { type: 'url_citation', url: 'https://news.example/a', title: 'A again' },
          { type: 'url_citation', url: 'javascript:alert(1)', title: 'bad' },
          { type: 'container_file_citation', file_id: 'f1' },
        ],
      },
    ],
  },
];

describe('vendor server tools in the Responses request', () => {
  it('sends no vendor tool when none is switched on', () => {
    const request = toOpenAiResponsesRequest(body);
    expect(request.tools).toBeUndefined();
    expect(request.max_tool_calls).toBeUndefined();
  });

  it('adds OpenAI web search and code with one call cap and clean domains', () => {
    const request = toOpenAiResponsesRequest(body, openAiTools);
    expect(request.tools).toEqual([
      {
        type: 'web_search',
        search_context_size: 'low',
        filters: { allowed_domains: ['example.com'] },
      },
      // The 1 GB container is named, so the price of the session never depends on a default.
      { type: 'code_interpreter', container: { type: 'auto', memory_limit: '1g' } },
    ]);
    expect(request.max_tool_calls).toBe(5);
    expect(request.reasoning).toEqual({ effort: 'low' });
    expect(request.service_tier).toBe('auto');
  });

  it('keeps function tools first and the tool choice for them', () => {
    const request = toOpenAiResponsesRequest(
      {
        ...body,
        tool_choice: 'auto',
        tools: [{ type: 'function', function: { name: 'f', description: 'd', parameters: {} } }],
      },
      openAiTools,
    );
    expect(request.tools?.map((tool) => tool.type)).toEqual([
      'function',
      'web_search',
      'code_interpreter',
    ]);
    expect(request.tool_choice).toBe('auto');
  });

  it('shapes the xAI request: five domains, no exclude with allow, no cap, effort kept', () => {
    const request = toOpenAiResponsesRequest(body, grokTools);
    expect(request.tools).toEqual([
      {
        type: 'web_search',
        filters: { allowed_domains: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com'] },
      },
      { type: 'code_interpreter' },
    ]);
    expect(request.max_tool_calls).toBeUndefined();
    expect(request.reasoning).toEqual({ effort: 'low' });
    expect(request.service_tier).toBeUndefined();
  });

  it('uses the exclude list for xAI when there is no allow list', () => {
    const request = toOpenAiResponsesRequest(body, {
      vendor: 'GROK',
      spec: { webSearch: { maxCalls: 1, blockedDomains: ['x.com'] } },
    });
    expect(request.tools).toEqual([
      { type: 'web_search', filters: { excluded_domains: ['x.com'] } },
    ]);
  });
});

describe('routing a turn with vendor tools', () => {
  it('sends OpenAI of any model and Grok to /responses, and only with the tools on', () => {
    expect(needsOpenAiResponsesApi('OPENAI', 'gpt-5.5', body, openAiTools)).toBe(true);
    expect(needsOpenAiResponsesApi('GROK', 'grok-4', body, grokTools)).toBe(true);
    expect(needsOpenAiResponsesApi('GROK', 'grok-4', body)).toBe(false);
    expect(needsOpenAiResponsesApi('OPENAI', 'gpt-5.5', body)).toBe(false);
  });

  it('refuses tools of another vendor and empty tool sets', () => {
    expect(needsOpenAiResponsesApi('GROK', 'grok-4', body, openAiTools)).toBe(false);
    expect(needsOpenAiResponsesApi('DEEPSEEK', 'x', body, openAiTools)).toBe(false);
    expect(needsOpenAiResponsesApi('OPENAI', 'gpt-5.5', body, { vendor: 'OPENAI', spec: {} })).toBe(
      false,
    );
  });

  it('streams to /responses with the tools in the body', () => {
    const target = openAiStreamTarget('GROK', 'grok-4', 'https://api.example/v1', body, grokTools);
    expect(target.url).toBe('https://api.example/v1/responses');
    expect(target.translateEvent).toBeDefined();
  });
});

describe('reading the reply', () => {
  it('counts calls and keeps only http(s) cited pages once', () => {
    expect(readVendorServerToolUsage(output)).toEqual({
      web_search_calls: 1,
      code_execution_calls: 1,
      sources: [{ url: 'https://news.example/a', title: 'A' }],
    });
  });

  it('reports nothing when no vendor tool ran', () => {
    expect(readVendorServerToolUsage([{ type: 'message', content: [] }])).toBeUndefined();
    expect(readVendorServerToolUsage(undefined)).toBeUndefined();
  });

  it('puts the usage on the buffered translation', () => {
    const response = fromOpenAiResponsesResponse({ id: 'r', status: 'completed', output });
    expect(response.server_tool_usage?.web_search_calls).toBe(1);
    expect(response.choices[0]?.message?.content).toBe('Answer');
  });

  it('puts the usage on the streamed usage chunk', () => {
    const translate = createOpenAiResponsesStreamTranslator();
    const chunks = translate({
      type: 'response.completed',
      response: { output, usage: { input_tokens: 5, output_tokens: 7 } },
    });
    expect(chunks.at(-1)?.usage?.server_tool_usage?.code_execution_calls).toBe(1);
  });
});
