/**
 * Fixes to vendor rows that production already holds, as a small table (ADR-308, ADR-309). The seeder only ever adds
 * what is missing and never touches a row that exists, so a mistake in an older seed would live on forever; this
 * table is the one safe way to correct it.
 *
 * A correction names a template and the exact old value of every field it changes. It is applied to a row made from
 * that template (never a hand-made row, never an old provider, never an archived one) ONLY when every named field
 * still equals its old value exactly. A row an admin edited in any of those fields is left alone, whole. Each
 * correction is applied in one write, so a row is never half corrected, and once applied it no longer matches, so a
 * restart does nothing. Add one entry per mistake; never edit or remove an old one (a row restored from a backup
 * is corrected again).
 */
export type ProviderCorrection = {
  /** A stable name for the log. */
  id: string;
  /** The slug of the template the rows were made from. */
  templateSlug: string;
  /** Fields of the row's public config, by dotted path: the old value they must still hold and the value to write. */
  config?: ReadonlyArray<{ path: string; from: unknown; to: unknown }>;
  /** The row's own timeout in milliseconds. */
  timeoutMs?: { from: number; to: number };
};

/** invariant(provider-limit): the 15 seconds the first seed gave a Serpent web row, which a row must still hold to be corrected. */
const SERPENT_WEB_OLD_TIMEOUT_MS = 15_000;
/** invariant(provider-limit): three pages of Brave, DuckDuckGo or Yahoo take 3 to 16 seconds at the vendor (measured 2026-12-17); the old 15 seconds timed two of them out. A row's own timeout is its admin field. */
const SERPENT_WEB_TIMEOUT_MS = 30_000;

export const PROVIDER_CORRECTIONS: readonly ProviderCorrection[] = [
  {
    id: '2026-12-17-serpent-web-timeout',
    templateSlug: 'serpent-web',
    timeoutMs: { from: SERPENT_WEB_OLD_TIMEOUT_MS, to: SERPENT_WEB_TIMEOUT_MS },
  },
  {
    id: '2026-12-17-serpent-news-list-path',
    templateSlug: 'serpent-news',
    config: [{ path: 'mapping.response.itemsPath', from: 'articles', to: 'results.articles' }],
  },
  {
    id: '2026-12-17-serpent-instagram-post-date',
    templateSlug: 'serpent-instagram-profile',
    config: [{ path: 'read.fields.publishedAt', from: 'date', to: 'timestamp' }],
  },
];
