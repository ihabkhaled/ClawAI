import type { CuratedEntryView } from '@claw/shared-types';

/** The entries a publish run can act on: unproven drafts that nobody has switched on. */
export function publishableDrafts(entries: readonly CuratedEntryView[]): CuratedEntryView[] {
  return entries.filter(
    (entry) =>
      entry.status === 'DRAFT' &&
      entry.needsVerification &&
      !entry.globallyEnabled &&
      !entry.deleted,
  );
}
