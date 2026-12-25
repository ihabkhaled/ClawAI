import { SNAPSHOT_VIEWS } from '../constants/models-snapshot.constants';
import { type UpstreamModelSnapshotEntry } from '../types/connectors.types';

/** The rows and fields of one named view; everything for no name or an unknown one. */
export function toSnapshotView(
  models: UpstreamModelSnapshotEntry[],
  name: string | undefined,
): Partial<UpstreamModelSnapshotEntry>[] {
  const view = Object.entries(SNAPSHOT_VIEWS).find(([key]) => key === name)?.[1];
  if (view === undefined) return models;
  const wanted = new Set<string>(view.fields);
  const rows = view.keeps === undefined ? models : models.filter(view.keeps);
  return rows.map((model) =>
    Object.fromEntries(
      Object.entries(model).filter(([field, value]) => wanted.has(field) && value !== undefined),
    ),
  );
}
