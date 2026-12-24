import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';

import { VideoFailureCode } from '../../../common/enums';
import { OMNI_OPERATION_PREFIX, VIDEO_MAX_BYTES } from '../constants/video-generation.constants';
import type { VideoClipSource } from '../types/video-clip-stream.types';
import type { VideoProviderClient, VideoProviderConfig } from '../types/video-generation.types';
import { ClipTooLargeError, OmniClipStore } from './omni-clip-store.utility';
import { toVideoProviderException, videoFailure } from './video-provider-error.utility';

function fileSource(operationId: string): VideoClipSource {
  const file = OmniClipStore.claim(operationId);
  if (file === undefined) {
    throw videoFailure(VideoFailureCode.NO_VIDEO_RETURNED, 'The finished clip is gone');
  }
  return {
    sizeBytes: file.sizeBytes,
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the path the clip store wrote itself
    open: () => createReadStream(file.path),
    dispose: () => OmniClipStore.removeFile(file.path),
  };
}

/**
 * The finished clip as something the store step can stream. An Omni clip is already a file of this
 * service and is read from there. A provider that can open its download as a stream
 * (`openDownload`: Grok, OpenRouter) is written to a private file as it arrives, so the clip is never
 * held whole in memory, then read back from that file. Only a provider that hands back bytes only is
 * streamed from the bytes it returned.
 */
export async function resolveVideoClip(
  client: VideoProviderClient,
  config: VideoProviderConfig,
  downloadUrl: string,
): Promise<VideoClipSource> {
  if (downloadUrl.startsWith(OMNI_OPERATION_PREFIX)) {
    return fileSource(downloadUrl);
  }
  if (client.openDownload !== undefined) {
    const stream = await client.openDownload(config, downloadUrl);
    try {
      return fileSource(await OmniClipStore.putStream(stream, VIDEO_MAX_BYTES));
    } catch (error: unknown) {
      stream.destroy();
      if (error instanceof ClipTooLargeError) {
        throw videoFailure(
          VideoFailureCode.VIDEO_TOO_LARGE,
          `more than ${String(error.maxBytes)} bytes`,
        );
      }
      throw toVideoProviderException(error, 'Video');
    }
  }
  const bytes = await client.download(config, downloadUrl);
  return {
    sizeBytes: bytes.length,
    open: () => Readable.from([bytes]),
    dispose: () => Promise.resolve(),
  };
}
