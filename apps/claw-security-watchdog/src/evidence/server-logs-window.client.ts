// The internal log-window read of server-logs. Each row is rebuilt field by field from the
// allow-list below, so a line's text can never reach the watchdog even if the service sent it.
import { assertSafeRequestUrl } from '@claw/shared-utilities/url-guard';

import { redactText } from '../explorer/export-redact';
import {
  LOG_SERVICES,
  MAX_FIELD_CHARS,
  MAX_RESPONSE_BYTES,
  MAX_STATEMENT_TABLES,
} from './evidence.constants';
import type { EvidenceReason, LogRow, WindowQuery, WindowResult } from './evidence.types';

export class EvidenceReadError extends Error {
  constructor(readonly reason: EvidenceReason) {
    super(`log window read failed: ${reason}`);
  }
}

export interface WindowTarget {
  url: string;
  token: string;
  timeoutMs: number;
}

const TEXT_FIELDS = [
  'method',
  'route',
  'requestId',
  'userId',
  'username',
  'email',
  'ip',
  'code',
] as const;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? redactText(value.slice(0, MAX_FIELD_CHARS)) : null;

function toStatement(value: unknown): LogRow['statement'] {
  const { verb, tables } = asRecord(value);
  const safeVerb = text(verb);
  if (safeVerb === null || !Array.isArray(tables)) return undefined;
  const names = tables.slice(0, MAX_STATEMENT_TABLES).map(text);
  return { verb: safeVerb, tables: names.filter((name): name is string => name !== null) };
}

function toRow(value: unknown): LogRow | null {
  const raw = asRecord(value);
  const time = text(raw['time']);
  const service = text(raw['service']);
  const level = text(raw['level']);
  if (time === null || service === null || level === null) return null;
  if (Number.isNaN(Date.parse(time)) || !LOG_SERVICES.includes(service)) return null;
  const row: LogRow = { time, service, level };
  if (typeof raw['status'] === 'number') row.status = raw['status'];
  for (const field of TEXT_FIELDS) {
    // `field` comes from the constant list above, never from the response.
    // eslint-disable-next-line security/detect-object-injection
    const safe = text(raw[field]);
    // eslint-disable-next-line security/detect-object-injection
    if (safe !== null) row[field] = safe;
  }
  const statement = toStatement(raw['statement']);
  if (statement !== undefined) row.statement = statement;
  return row;
}

async function readCappedText(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) throw new EvidenceReadError('bad-response');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseBody(body: string): WindowResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new EvidenceReadError('bad-response');
  }
  const { rows, truncated } = asRecord(parsed);
  if (!Array.isArray(rows) || typeof truncated !== 'boolean') {
    throw new EvidenceReadError('bad-response');
  }
  return { rows: rows.map(toRow).filter((row): row is LogRow => row !== null), truncated };
}

export async function fetchLogWindow(
  target: WindowTarget,
  query: WindowQuery,
): Promise<WindowResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), target.timeoutMs);
  try {
    const url = new URL(`${target.url}/api/v1/internal/server-logs/window`);
    url.searchParams.set('from', query.from.toISOString());
    url.searchParams.set('to', query.to.toISOString());
    url.searchParams.set('services', query.services.join(','));
    if (query.requestId !== undefined) url.searchParams.set('requestId', query.requestId);
    const response = await fetch(assertSafeRequestUrl(url.toString()), {
      method: 'GET',
      headers: { Authorization: `Service ${target.token}` },
      signal: controller.signal,
      redirect: 'error',
    });
    if (!response.ok) throw new EvidenceReadError('service-unreachable');
    return parseBody(await readCappedText(response));
  } catch (error) {
    if (error instanceof EvidenceReadError) throw error;
    throw new EvidenceReadError(controller.signal.aborted ? 'timeout' : 'service-unreachable');
  } finally {
    clearTimeout(timer);
  }
}
