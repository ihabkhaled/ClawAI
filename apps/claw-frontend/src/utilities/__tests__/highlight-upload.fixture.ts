import {
  HighlightUploadStatus,
  HighlightYoutubeAvailability,
  type HighlightProbeResponse,
  type HighlightUploadView,
} from '@claw/shared-types';

import { highlightUploadManager } from '@/services/highlights/highlight-upload-manager';

export const uploadSource: HighlightProbeResponse = {
  probeToken: 'token-1',
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  platform: 'UPLOAD',
  watchUrl: '',
  title: null,
  durationMs: 600_000,
  width: 1920,
  height: 1080,
  youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
};

export function uploadView(overrides: Partial<HighlightUploadView> = {}): HighlightUploadView {
  return {
    id: 'up1',
    status: HighlightUploadStatus.UPLOADING,
    sizeBytes: 10,
    chunkBytes: 4,
    totalChunks: 3,
    receivedChunks: [],
    errorCode: null,
    source: null,
    expiresAt: '2026-12-02T12:00:00.000Z',
    ...overrides,
  };
}

export const createdUpload = { ...uploadView(), maxSourceSeconds: 1800, maxUploadBytes: 1000 };

/** A file that starts like an MP4 and says nothing else about itself. */
export function videoFile(name = 'holiday.mp4', size = 10, lastModified = 1000): File {
  const bytes = new Uint8Array(size);
  bytes.set([0x66, 0x74, 0x79, 0x70].slice(0, Math.max(0, size - 4)), Math.min(4, size));
  return new File([bytes], name, { type: 'video/mp4', lastModified });
}

/** The manager is one per browser tab: a test starts from a tab that holds nothing. */
export function resetHighlightUpload(): void {
  highlightUploadManager.stopForSignOut();
  window.localStorage.clear();
}
