import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { VendorToolCapField, VendorToolKind } from '../enums/vendor-tool.enums';

/**
 * Surfaces whose single answer may carry a vendor tool. Every other surface (Deep research, the coding agent,
 * repair, critic, judge and the many-candidate labs) never does, so a vendor search cannot reach research results
 * or multiply its price by the number of candidates.
 */
export const VENDOR_TOOL_SURFACES: ReadonlySet<ChatSurface> = new Set([
  ChatSurface.CHAT,
  ChatSurface.COMPARE,
]);

/**
 * Which provider offers which server tool, and the request field that caps its uses.
 * Source: provider-tools research, vendor-anthropic.md (max_uses), vendor-openai.md (max_tool_calls),
 * vendor-google.md and vendor-xai-groq.md (tool exists; a per-request cap field is not verified, so none is sent).
 */
export const VENDOR_TOOL_SUPPORT: Readonly<
  Record<string, Readonly<Partial<Record<VendorToolKind, VendorToolCapField | null>>>>
> = {
  ANTHROPIC: {
    [VendorToolKind.WEB_SEARCH]: VendorToolCapField.MAX_USES,
    [VendorToolKind.CODE_EXECUTION]: null,
  },
  OPENAI: {
    [VendorToolKind.WEB_SEARCH]: VendorToolCapField.MAX_TOOL_CALLS,
    [VendorToolKind.CODE_EXECUTION]: VendorToolCapField.MAX_TOOL_CALLS,
  },
  GEMINI: { [VendorToolKind.WEB_SEARCH]: null, [VendorToolKind.CODE_EXECUTION]: null },
  GROK: { [VendorToolKind.WEB_SEARCH]: null, [VendorToolKind.CODE_EXECUTION]: null },
};

// invariant(wire): auth-service refuses a finalize with more than 1000 tool calls, and a refused finalize is free output.
export const VENDOR_TOOL_WIRE_CALLS_MAX = 1000;

// invariant(provider-limit): OpenAI's code container is billed per container session, and one answer opens one automatic container.
export const VENDOR_CODE_SESSIONS_PER_ANSWER = 1;

// invariant(wire): a stored link is cut at the length browsers and proxies still accept.
export const VENDOR_TOOL_SOURCE_URL_MAX_CHARS = 2048;

// invariant(wire): a stored page title is a label, not a text body.
export const VENDOR_TOOL_SOURCE_TITLE_MAX_CHARS = 200;

// invariant(wire): only web links are kept; a vendor result can never smuggle a script or file address into the page.
export const VENDOR_TOOL_SOURCE_URL_PATTERN = /^https?:\/\/[^\s]+$/iu;

// invariant(provider-limit): the vendor search that Gemini grounding always bills once when it answered from search.
export const VENDOR_TOOL_MIN_SEARCHES_WHEN_GROUNDED = 1;

// Metadata key of the assistant message that records what vendor tools did.
export const VENDOR_TOOL_METADATA_KEY = 'vendorTools';

// invariant(wire): the most sources one answer stores whatever the setting says; it equals the setting's own maximum.
export const VENDOR_TOOL_SOURCES_STORE_MAX = 20;

// invariant(wire): control characters in vendor-supplied text are stripped before it is stored or shown.
// eslint-disable-next-line no-control-regex -- the control range is exactly what this must match
export const VENDOR_TOOL_CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/gu;
