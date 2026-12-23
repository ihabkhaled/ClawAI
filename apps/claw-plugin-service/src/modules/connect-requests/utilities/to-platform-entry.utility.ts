import type { EntryDb, PlatformEntryRecord } from '../types/connect-request.types';

export function toPlatformEntry(row: EntryDb): PlatformEntryRecord {
  const current = row.versions.find((version) => version.id === row.currentVersionId);
  return {
    id: row.id,
    slug: row.slug,
    category: row.category,
    iconKey: row.iconKey,
    translations: row.translations,
    allowedPlanSlugs: row.allowedPlanSlugs,
    currentVersionId: row.currentVersionId,
    manifest: current?.manifest ?? null,
  };
}
