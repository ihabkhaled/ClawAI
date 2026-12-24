import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { buildInterServiceAuthHeader } from '@common/utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  FILE_SERVICE_ANSWER_MAX_BYTES,
  FILE_SERVICE_CONTENT_TYPE,
  FILE_SERVICE_CREATED_STATUS,
  FILE_SERVICE_MEDIA_CLASS_HEADER,
  FILE_SERVICE_MEDIA_CLASS_VIDEO,
  FILE_SERVICE_SIZE_HEADER,
  FILE_SERVICE_STORE_VIDEO_STREAM_PATH,
} from '../constants/video-clip-stream.constants';
import { VIDEO_STORE_TIMEOUT_MS } from '../constants/video-generation.constants';
import type { VideoClipSource, VideoClipUploadTarget } from '../types/video-clip-stream.types';

function fileIdOf(text: string): string | undefined {
  try {
    const body: unknown = JSON.parse(text);
    const fileId =
      typeof body === 'object' && body !== null && 'fileId' in body ? body.fileId : undefined;
    return typeof fileId === 'string' && fileId.length > 0 ? fileId : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Sends a finished clip to file-service as raw bytes (`store-generated-video-stream`): the body is read from the
 * clip as it goes out, with its Content-Length and the same `x-scan-size`, never base64 and never whole in memory.
 * file-service scans it before it stores it (rule 73) and answers `201 { fileId }`; any other answer, a clip that
 * changed size while it was sent, a broken connection or the deadline is an error that names the status only: no
 * body, name or user is put in the message. One try: a stream cannot be replayed.
 */
export function uploadVideoClip(
  clip: VideoClipSource,
  target: VideoClipUploadTarget,
): Promise<string> {
  const app = AppConfig.get();
  const url = assertSafeRequestUrl(
    `${app.FILE_SERVICE_URL}${FILE_SERVICE_STORE_VIDEO_STREAM_PATH}`,
    declaredHost(app.FILE_SERVICE_URL),
  );
  url.searchParams.set('userId', target.userId);
  url.searchParams.set('filename', target.filename);
  url.searchParams.set('mimeType', target.mimeType);
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let status: number | null = null;
    let answer = '';
    let sent = 0;
    const source = clip.open();
    const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = transport(url, {
      method: 'POST',
      agent: false,
      headers: {
        'content-type': FILE_SERVICE_CONTENT_TYPE,
        'content-length': String(clip.sizeBytes),
        [FILE_SERVICE_SIZE_HEADER]: String(clip.sizeBytes),
        [FILE_SERVICE_MEDIA_CLASS_HEADER]: FILE_SERVICE_MEDIA_CLASS_VIDEO,
        Authorization: buildInterServiceAuthHeader(),
      },
    });
    const finish = (error: Error | null, fileId?: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      source.destroy();
      request.destroy();
      if (error === null && fileId !== undefined) {
        resolve(fileId);
      } else {
        reject(error ?? new Error('file-service did not return a file id'));
      }
    };
    const decided = (): void => {
      const fileId = status === FILE_SERVICE_CREATED_STATUS ? fileIdOf(answer) : undefined;
      finish(
        fileId === undefined
          ? new Error(`file-service refused the clip (status ${String(status)})`)
          : null,
        fileId,
      );
    };
    request.on('response', (response) => {
      status = response.statusCode ?? 0;
      response.on('data', (chunk: Buffer) => {
        if (answer.length < FILE_SERVICE_ANSWER_MAX_BYTES) {
          answer += chunk.toString('utf8');
        }
      });
      response.on('end', decided);
      response.on('error', decided);
    });
    request.on('error', () => {
      if (status === null) {
        finish(new Error('file-service could not be reached'));
      } else {
        decided();
      }
    });
    source.on('data', (chunk: Buffer | string) => {
      sent += chunk.length;
    });
    source.on('end', () => {
      if (sent !== clip.sizeBytes) {
        finish(new Error('the clip changed while it was sent'));
      }
    });
    source.on('error', () => {
      finish(new Error('the clip could not be read'));
    });
    AbortSignal.timeout(VIDEO_STORE_TIMEOUT_MS).addEventListener(
      'abort',
      () => {
        finish(new Error('file-service did not answer in time'));
      },
      { once: true },
    );
    source.pipe(request);
  });
}
