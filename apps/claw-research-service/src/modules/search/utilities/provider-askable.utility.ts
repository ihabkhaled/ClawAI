import { parseGenericMapping } from './generic-http-config.utility';

/** The few fields of a row this check reads. */
export type AskableRow = {
  kind: string;
  templateId: string | null;
  encryptedSecret: string | null;
  publicConfig: unknown;
  archivedAt: Date | null;
  creditExhaustedAt: Date | null;
};

// Kinds that exist only as rows made from templates or by hand: no older row can depend on being asked without a key.
const KEY_CHECKED_KINDS: ReadonlySet<string> = new Set(['GENERIC_HTTP', 'ACTOR_RUN']);
const ALWAYS_NEED_KEY: ReadonlySet<string> = new Set([
  'TAVILY',
  'EXA',
  'FIRECRAWL',
  'BRAVE',
  'SERPAPI',
  'ACTOR_RUN',
]);

/** True when the row cannot work without a key: a keyed vendor, or a custom mapping whose auth is not NONE. */
export function providerNeedsKey(row: Pick<AskableRow, 'kind' | 'publicConfig'>): boolean {
  if (row.kind === 'GENERIC_HTTP') {
    const mapping = parseGenericMapping(row.publicConfig);
    return mapping?.auth.in !== 'NONE';
  }
  return ALWAYS_NEED_KEY.has(row.kind);
}

/**
 * Whether search may ask this row. An archived row and a row the vendor said is out of credit are never asked. A row made
 * from a template, or of a custom kind, with no key is never asked either. Rows older than templates keep exactly today's
 * rule (enabled and ACTIVE): this check adds no new refusal for them.
 */
export function isAskableProvider(row: AskableRow): boolean {
  if ((row.archivedAt ?? null) !== null || (row.creditExhaustedAt ?? null) !== null) {
    return false;
  }
  const keyChecked = (row.templateId ?? null) !== null || KEY_CHECKED_KINDS.has(row.kind);
  return !keyChecked || (row.encryptedSecret ?? null) !== null || !providerNeedsKey(row);
}
