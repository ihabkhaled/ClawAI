import type { HighlightAssetKind } from '../../../../generated/prisma';
import type {
  HighlightAssetRef,
  HighlightDiskUsage,
  HighlightFileDigest,
  HighlightNewAsset,
} from '../types/highlight-media.types';
import type { FencedTx } from '../types/highlight-stage.types';

/** Disk reservations, job paths and assets. Provided by media under HIGHLIGHT_MEDIA_WORKSPACE_PORT. */
export type MediaWorkspacePort = {
  /**
   * Reserves bytes under the global disk budget with an advisory lock. False when the budget or the
   * minimum free space would be exceeded.
   */
  reserveDisk(jobId: string, bytes: bigint): Promise<boolean>;
  releaseDisk(jobId: string): Promise<void>;
  /** The job's work directory (created, owned by the service user). Built from the validated id. */
  jobDirectory(jobId: string): Promise<string>;
  /**
   * A path inside the job's directory for a fixed file name. Throws on a name that is not fixed.
   * With `generation` it is the partial path `<name>.part-<generation>` (HIGHLIGHT_PARTIAL_FILE_MARKER):
   * a tool writes there and renames atomically to the final name only when it is complete, so a
   * stale holder (an older lease generation) can never leave a half file under the final name.
   */
  workFilePath(jobId: string, name: string, generation?: number): string;
  /** Records a file in the same fenced transaction that finishes the unit that made it. */
  registerAsset(tx: FencedTx, asset: HighlightNewAsset): Promise<HighlightAssetRef>;
  findAsset(jobId: string, kind: HighlightAssetKind): Promise<HighlightAssetRef | null>;
  listAssets(jobId: string, kind: HighlightAssetKind): Promise<HighlightAssetRef[]>;
  /**
   * The absolute path of an existing, size-checked asset. Throws
   * HighlightError(HIGHLIGHT_ASSET_MISSING) when it is gone or corrupt.
   */
  openAsset(asset: HighlightAssetRef): Promise<string>;
  describeFile(path: string): Promise<HighlightFileDigest>;
  removeJobFiles(jobId: string, kinds?: readonly HighlightAssetKind[]): Promise<void>;
  diskUsage(): Promise<HighlightDiskUsage>;
};
