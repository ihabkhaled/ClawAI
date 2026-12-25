import { MCP_INLINE_DATA_ADDRESS, MCP_RESOURCE_ADDRESS_MAX } from '../constants/mcp.constants';
import {
  embeddedResourceBlockSchema,
  resourceLinkBlockSchema,
  textBlockSchema,
} from '../schemas/json-rpc.schema';
import { type McpContentBlock } from '../types/mcp-client.types';
import { stripHostileText } from './strip-hostile-text.utility';

/** A server-written address on one line, or null when it is not fit to show. */
function cleanAddress(uri: string): string | null {
  const address = stripHostileText(uri, false).trim();
  const usable =
    address.length > 0 &&
    address.length <= MCP_RESOURCE_ADDRESS_MAX &&
    !MCP_INLINE_DATA_ADDRESS.test(address);
  return usable ? address : null;
}

/**
 * What one block of a tool result gives the model, or null when it gives nothing. Text (a text
 * block or an embedded text resource) is kept as the server wrote it: it is untrusted, and the
 * result fence cleans, caps and wraps it like any other tool text. A link is its address. Binary
 * bytes are never turned into text; the model is told which resource was left out.
 */
export function readContentBlock(block: unknown): McpContentBlock | null {
  const text = textBlockSchema.safeParse(block);
  if (text.success) return { content: text.data.text };

  const link = resourceLinkBlockSchema.safeParse(block);
  if (link.success) {
    const address = cleanAddress(link.data.uri);
    return address === null ? null : { note: `[resource link: ${address}]` };
  }

  const embedded = embeddedResourceBlockSchema.safeParse(block);
  if (!embedded.success) return null;
  const { uri, mimeType, text: body, blob } = embedded.data.resource;
  if (body !== undefined) return { content: body };
  const address = cleanAddress(uri);
  if (blob === undefined || address === null) return null;
  const kind = mimeType === undefined ? '' : ` (${stripHostileText(mimeType, false)})`;
  return { note: `[binary resource left out: ${address}${kind}]` };
}
