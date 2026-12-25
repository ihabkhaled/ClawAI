import { type UpstreamModelSnapshotEntry } from './connectors.types';

export type SnapshotView = {
  fields: readonly (keyof UpstreamModelSnapshotEntry)[];
  keeps?: (model: UpstreamModelSnapshotEntry) => boolean;
};
