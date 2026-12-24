// Request side of OpenAI's Responses API (`/v1/responses`). Only the fields the
// translation from our Chat Completions body can produce.

import type { OpenAiChatRequest } from './execution.types';
import type { VendorServerToolEntry } from './vendor-server-tools.types';

// What the translator accepts: the body the manager builds, plus
// `response_format`, which no builder sends today.
export type OpenAiResponsesSourceBody = OpenAiChatRequest & {
  response_format?: OpenAiChatResponseFormat;
};

export type OpenAiChatResponseFormat =
  | { type: 'text' }
  | { type: 'json_object' }
  | {
      type: 'json_schema';
      json_schema: {
        name: string;
        schema: Record<string, unknown>;
        strict?: boolean;
        description?: string;
      };
    };

export type OpenAiResponsesInputText = { type: 'input_text'; text: string };

export type OpenAiResponsesInputImage = {
  type: 'input_image';
  image_url: string;
  detail: 'auto';
};

export type OpenAiResponsesInputFile = {
  type: 'input_file';
  filename: string;
  file_data: string;
};

export type OpenAiResponsesContentPart =
  OpenAiResponsesInputText | OpenAiResponsesInputImage | OpenAiResponsesInputFile;

// An assistant turn may only be a plain string: the API refuses `input_text`
// parts under the assistant role.
export type OpenAiResponsesMessageItem = {
  role: string;
  content: string | OpenAiResponsesContentPart[];
};

// No `id` on purpose: an `fc_…` id makes the API demand the stored reasoning
// item it was produced with, which `store: false` does not keep.
export type OpenAiResponsesFunctionCallItem = {
  type: 'function_call';
  call_id: string;
  name: string;
  arguments: string;
};

export type OpenAiResponsesFunctionCallOutputItem = {
  type: 'function_call_output';
  call_id: string;
  output: string;
};

export type OpenAiResponsesReasoningItem = {
  type: 'reasoning';
  id: string;
  summary: unknown[];
  encrypted_content: string;
};

export type OpenAiResponsesInputItem =
  | OpenAiResponsesMessageItem
  | OpenAiResponsesFunctionCallItem
  | OpenAiResponsesFunctionCallOutputItem
  | OpenAiResponsesReasoningItem;

// Flat, unlike Chat Completions' `{ type, function: {...} }`.
export type OpenAiResponsesFunctionTool = {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict: false;
};

export type OpenAiResponsesTextFormat =
  | { type: 'text' }
  | { type: 'json_object' }
  | {
      type: 'json_schema';
      name: string;
      schema: Record<string, unknown>;
      strict?: boolean;
      description?: string;
    };

export type OpenAiResponsesRequest = {
  model: string;
  input: OpenAiResponsesInputItem[];
  stream: boolean;
  store: false;
  tools?: Array<OpenAiResponsesFunctionTool | VendorServerToolEntry>;
  max_tool_calls?: number;
  tool_choice?: string;
  max_output_tokens?: number;
  reasoning?: { effort: string };
  text?: { format: OpenAiResponsesTextFormat };
  temperature?: number;
  service_tier?: string;
};
