// From gpt-5.6 on, OpenAI refuses function tools on `/chat/completions` while the
// model reasons ("Function tools with reasoning_effort are not supported for
// <model> in /v1/chat/completions. To use function tools, use /v1/responses or
// set reasoning_effort to 'none'."), so a tool turn must go to the Responses API.
//
// A family match, like OPENAI_REASONING_MODEL_PATTERN: gpt-5.6 up to 5.x, and
// every later generation. gpt-5.5 and older keep Chat Completions.
export const OPENAI_RESPONSES_MODEL_PATTERN = /^gpt-(?:5\.(?:[6-9]|[1-9]\d)|[6-9]|[12]\d)(?!\d)/u;

export const OPENAI_RESPONSES_PATH = '/responses';

// OpenAI refuses a request with more function tools than this. Runtime V2 admits
// more (RUNTIME_V2_TOOL_CATALOG_ENTRIES), so a larger catalog takes the
// prompt-JSON lane instead.
export const OPENAI_RESPONSES_MAX_TOOLS = 128;

// Where a tool call carries the reasoning items that must be sent back with its
// result: `extra_content.openai.reasoning_items`.
export const OPENAI_EXTRA_CONTENT_KEY = 'openai';
