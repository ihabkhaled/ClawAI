// Anthropic's own server tools (Anthropic runs them, ClawAI never executes anything).
// Type strings and field names read from https://platform.claude.com/docs/en/agents-and-tools/tool-use/
// web-search-tool, web-fetch-tool and code-execution-tool on 2026-12-24.

export const ANTHROPIC_WEB_SEARCH_TOOL_TYPE = 'web_search_20260318';
export const ANTHROPIC_WEB_SEARCH_TOOL_NAME = 'web_search';
export const ANTHROPIC_WEB_FETCH_TOOL_TYPE = 'web_fetch_20260318';
export const ANTHROPIC_WEB_FETCH_TOOL_NAME = 'web_fetch';
export const ANTHROPIC_CODE_EXECUTION_TOOL_TYPE = 'code_execution_20260521';
export const ANTHROPIC_CODE_EXECUTION_TOOL_NAME = 'code_execution';

// invariant(wire): `["direct"]` keeps the model calling the tool itself. The default on the 2026 versions routes
// the call through code execution (dynamic filtering), which hides the use from the per-turn maximum and from
// the unit counters this service bills on.
export const ANTHROPIC_ALLOWED_CALLERS_DIRECT: readonly string[] = ['direct'];

export const ANTHROPIC_BLOCK_WEB_SEARCH_RESULT = 'web_search_tool_result';
export const ANTHROPIC_BLOCK_WEB_FETCH_RESULT = 'web_fetch_tool_result';
export const ANTHROPIC_WEB_SEARCH_RESULT_ITEM = 'web_search_result';
export const ANTHROPIC_WEB_FETCH_RESULT_ITEM = 'web_fetch_result';
export const ANTHROPIC_CITATION_WEB_SEARCH_LOCATION = 'web_search_result_location';

export const ANTHROPIC_SERVER_TOOL_USE_FIELD = 'server_tool_use';
export const ANTHROPIC_WEB_SEARCH_REQUESTS_FIELD = 'web_search_requests';
export const ANTHROPIC_WEB_FETCH_REQUESTS_FIELD = 'web_fetch_requests';
export const ANTHROPIC_CODE_EXECUTION_REQUESTS_FIELD = 'code_execution_requests';

// invariant(display): a source is shown to a user as a link; only these schemes are ever linked.
export const ANTHROPIC_SOURCE_URL_PROTOCOLS: readonly string[] = ['http:', 'https:'];

// invariant(display): a page title is a label, never a document.
export const ANTHROPIC_SOURCE_TITLE_MAX_CHARS = 300;
