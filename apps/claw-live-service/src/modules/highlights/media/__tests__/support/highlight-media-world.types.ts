import type { Mock } from 'vitest';

import type { HighlightMediaFilesAdapter } from '../../adapters/highlight-media-files.adapter';
import type { HighlightMediaWorkspaceService } from '../../services/highlight-media-workspace.service';
import type { FakeMediaRepository } from './highlight-media-world';

export type HighlightMediaTestPolicy = {
  active: Mock<() => Promise<unknown>>;
  byVersion: Mock;
  planPolicy: Mock;
  invalidate: Mock;
};

export type HighlightMediaTestConfig = {
  diskBudgetBytes: number;
  minFreeDiskBytes: number;
  ffmpegThreads: number;
  deniedPlatforms: string[];
};

export type HighlightMediaTestWorld = {
  root: string;
  files: HighlightMediaFilesAdapter;
  repository: FakeMediaRepository;
  policy: HighlightMediaTestPolicy;
  config: HighlightMediaTestConfig;
  workspace: HighlightMediaWorkspaceService;
  remove: () => Promise<void>;
};
