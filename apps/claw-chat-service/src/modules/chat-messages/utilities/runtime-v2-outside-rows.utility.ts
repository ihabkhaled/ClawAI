import {
  RUNTIME_V2_ADDRESS_DEPTH,
  RUNTIME_V2_ADDRESS_KEYS,
  RUNTIME_V2_ADDRESS_TOOLS,
  RUNTIME_V2_LOCAL_OPERATIONS,
  RUNTIME_V2_LOOPBACK_HOST,
  RUNTIME_V2_LOOPBACK_SUFFIX,
  RUNTIME_V2_OUTSIDE_TOOLS,
} from '../constants/runtime-v2-outside-text.constants';
import type {
  RuntimeV2ToolExchange,
  RuntimeV2ToolRow,
} from '../types/runtime-v2-outside-rows.types';

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function parsed(content: string): Record<string, unknown> | undefined {
  try {
    return asRecord(JSON.parse(content));
  } catch {
    return undefined;
  }
}

function addresses(value: unknown, depth = 0): readonly string[] {
  return typeof value !== 'object' || value === null || depth > RUNTIME_V2_ADDRESS_DEPTH
    ? []
    : Object.entries(value).flatMap(([key, inner]) =>
        typeof inner === 'string' && RUNTIME_V2_ADDRESS_KEYS.includes(key)
          ? [inner]
          : addresses(inner, depth + 1),
      );
}

function offThatMachine(address: string): boolean {
  if (!/^https?:/iu.test(address)) return false;
  try {
    const host = new URL(address).hostname;
    return !RUNTIME_V2_LOOPBACK_HOST.test(host) && !host.endsWith(RUNTIME_V2_LOOPBACK_SUFFIX);
  } catch {
    return true;
  }
}

/** True when the call brought text in from outside. A call that cannot be told counts. */
function carriesOutsideText({ request, result }: RuntimeV2ToolExchange): boolean {
  const toolName = request?.['toolName'];
  const operation = request?.['operation'];
  if (typeof toolName !== 'string' || typeof operation !== 'string') return true;
  if (RUNTIME_V2_OUTSIDE_TOOLS.includes(toolName)) return true;
  const local = RUNTIME_V2_LOCAL_OPERATIONS.get(toolName);
  if (local !== undefined) return !local.includes(operation);
  if (!RUNTIME_V2_ADDRESS_TOOLS.includes(toolName)) return false;
  return addresses({ sent: request?.['arguments'], result: result?.['structured'] }).some(
    offThatMachine,
  );
}

/** Adds one row to its call. False for a row whose origin or record cannot be told. */
function placed(calls: Map<string, RuntimeV2ToolExchange>, row: RuntimeV2ToolRow): boolean {
  const origin = asRecord(asRecord(row.metadata)?.['runtimeV2']);
  const id = origin?.['invocationId'];
  const body = parsed(row.content);
  if (typeof id !== 'string') return false;
  if (origin?.['kind'] === 'tool-request') {
    calls.set(id, { ...calls.get(id), ...(body === undefined ? {} : { request: body }) });
    return body !== undefined;
  }
  if (origin?.['kind'] !== 'tool-result') return false;
  // A result too large to stay readable matters only to a tool judged by its address.
  calls.set(id, { ...calls.get(id), ...(body === undefined ? {} : { result: body }) });
  const tool = calls.get(id)?.request?.['toolName'];
  return (
    body !== undefined || (typeof tool === 'string' && !RUNTIME_V2_ADDRESS_TOOLS.includes(tool))
  );
}

/**
 * Whether an agent run's records in a thread hold text from outside. The user's own reads, edits and commands do not;
 * a page, a server, a pull request thread or a link does, and so does a row that cannot be told.
 */
export function toolRowsHoldOutsideText(rows: readonly RuntimeV2ToolRow[]): boolean {
  const calls = new Map<string, RuntimeV2ToolExchange>();
  const known = rows.map((row) => placed(calls, row)).every(Boolean);
  return !known || [...calls.values()].some(carriesOutsideText);
}
