import { VideoProcessingFailureReason } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { ComposerAttachmentState } from '@/enums/composer-attachment-state.enum';
import { FileIngestionStatus } from '@/enums/file-ingestion-status.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type { ComposerUploadEntry } from '@/types/composer-attachment.types';
import {
  classifyUploadError,
  describeComposerAttachmentChip,
  describeRefusedFile,
  isProcessingCancelled,
  resolveComposerAttachmentChips,
} from '@/utilities/composer-attachment.utility';

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}(${Object.values(params).join(',')})`;

function upload(overrides: Partial<ComposerUploadEntry>): ComposerUploadEntry {
  return {
    localId: 'upload-1',
    filename: 'voice-note.webm',
    state: ComposerAttachmentState.Uploading,
    fileId: null,
    reason: null,
    ...overrides,
  };
}

function file(ingestionStatus: FileIngestionStatus, extractionError: string | null = null) {
  return { id: 'file-1', filename: 'voice-note.webm', ingestionStatus, extractionError };
}

function stateOf(
  uploads: ComposerUploadEntry[],
  files: ReturnType<typeof file>[],
  selected: string[] = ['file-1'],
): ComposerAttachmentState | undefined {
  return resolveComposerAttachmentChips({ selectedFileIds: selected, uploads, files })[0]?.state;
}

describe('resolveComposerAttachmentChips — the chip life cycle', () => {
  it('uploading → uploaded → processing → ready', () => {
    expect(stateOf([upload({})], [], [])).toBe(ComposerAttachmentState.Uploading);

    const landed = upload({ state: ComposerAttachmentState.Uploaded, fileId: 'file-1' });
    // The id is selected but the file list has not refetched yet.
    expect(stateOf([landed], [])).toBe(ComposerAttachmentState.Uploaded);
    expect(stateOf([landed], [file(FileIngestionStatus.PENDING)])).toBe(
      ComposerAttachmentState.Processing,
    );
    expect(stateOf([landed], [file(FileIngestionStatus.PROCESSING)])).toBe(
      ComposerAttachmentState.Processing,
    );
    expect(stateOf([landed], [file(FileIngestionStatus.COMPLETED)])).toBe(
      ComposerAttachmentState.Ready,
    );
  });

  // Found live 2026-09-25: a video tile read "Ready" while file-service's job
  // was still running, because the list returned the persisted COMPLETED.
  // file-service now lists a placeholder video as PROCESSING (the same
  // effective status its internal readiness check reports), so the sequence
  // the chip sees for a video is PROCESSING, PROCESSING, ... then COMPLETED.
  it('keeps a video Processing across polls until its document lands', () => {
    const landed = upload({
      filename: 'qa-clip.mp4',
      state: ComposerAttachmentState.Uploaded,
      fileId: 'file-1',
    });
    const polls = [
      FileIngestionStatus.PROCESSING,
      FileIngestionStatus.PROCESSING,
      FileIngestionStatus.COMPLETED,
    ].map((status) => stateOf([landed], [file(status)]));

    expect(polls).toEqual([
      ComposerAttachmentState.Processing,
      ComposerAttachmentState.Processing,
      ComposerAttachmentState.Ready,
    ]);
  });

  it('a failed ingestion never shows the backend English; an unknown code is the generic key', () => {
    const chips = resolveComposerAttachmentChips({
      selectedFileIds: ['file-1'],
      uploads: [],
      files: [file(FileIngestionStatus.FAILED, 'Audio transcription failed: provider timed out')],
    });
    expect(chips[0]?.state).toBe(ComposerAttachmentState.Failed);
    expect(chips[0]?.detail).toBeNull();
    expect(chips[0]?.detailKey).toBe('mediaUi.attachmentState.failureDetail.generic');
    const draft = chips[0];
    if (draft === undefined) {
      throw new Error('expected a chip');
    }
    expect(describeComposerAttachmentChip(draft, t).note).toBe(
      'mediaUi.attachmentState.processingFailedReason: mediaUi.attachmentState.failureDetail.generic',
    );
  });

  it('keeps a failed upload visible until dismissed, and drops a deselected file', () => {
    const chips = resolveComposerAttachmentChips({
      selectedFileIds: [],
      uploads: [
        upload({ state: ComposerAttachmentState.Failed, reason: 'Network error' }),
        upload({ localId: 'upload-2', state: ComposerAttachmentState.Uploaded, fileId: 'gone' }),
      ],
      files: [],
    });
    expect(chips).toHaveLength(1);
    expect(chips[0]?.localId).toBe('upload-1');
  });
});

describe('describeComposerAttachmentChip — copy, never colour alone', () => {
  it('states a failed upload with its reason', () => {
    const [draft] = resolveComposerAttachmentChips({
      selectedFileIds: [],
      uploads: [upload({ state: ComposerAttachmentState.Failed, reason: 'Network error' })],
      files: [],
    });
    if (draft === undefined) {
      throw new Error('expected a chip');
    }
    const chip = describeComposerAttachmentChip(draft, t);
    expect(chip.stateLabel).toBe('mediaUi.attachmentState.failed');
    expect(chip.note).toBe('mediaUi.attachmentState.uploadFailedReason: Network error');
    expect(chip.removeLabel).toBe('mediaUi.attachmentState.remove(voice-note.webm)');
  });

  it('says processing does not block sending', () => {
    const [draft] = resolveComposerAttachmentChips({
      selectedFileIds: ['file-1'],
      uploads: [],
      files: [file(FileIngestionStatus.PROCESSING)],
    });
    if (draft === undefined) {
      throw new Error('expected a chip');
    }
    expect(describeComposerAttachmentChip(draft, t).note).toBe(
      'mediaUi.attachmentState.processingHint',
    );
  });

  it('names an unknown file generically instead of by id', () => {
    const [draft] = resolveComposerAttachmentChips({
      selectedFileIds: ['file-9'],
      uploads: [],
      files: [],
    });
    if (draft === undefined) {
      throw new Error('expected a chip');
    }
    expect(describeComposerAttachmentChip(draft, t).displayName).toBe('chat.attachedFile');
  });
});

describe('classifyUploadError', () => {
  it('reads 415 as unsupported and anything else as failed', () => {
    expect(classifyUploadError(new ApiClientError({ message: 'x', status: 415 }))).toBe(
      ComposerAttachmentState.Unsupported,
    );
    expect(classifyUploadError(new ApiClientError({ message: 'x', status: 500 }))).toBe(
      ComposerAttachmentState.Failed,
    );
    expect(classifyUploadError(new Error('offline'))).toBe(ComposerAttachmentState.Failed);
  });

  it('reads a refusal whose sentence says "unsupported type" as Unsupported, whatever its status', () => {
    const refused = (status: number, code: string, reasonCodes?: string[]): ApiClientError =>
      new ApiClientError({ message: 'x', status, code, reasonCodes });
    expect(classifyUploadError(refused(400, 'INVALID_MIME_TYPE'))).toBe(
      ComposerAttachmentState.Unsupported,
    );
    expect(
      classifyUploadError(
        refused(422, 'FILE_SECURITY_CHECK_FAILED', ['magic_bytes', 'mime_magic_mismatch']),
      ),
    ).toBe(ComposerAttachmentState.Unsupported);
    expect(
      classifyUploadError(
        refused(422, 'FILE_SECURITY_CHECK_FAILED', ['filename_validation', 'dangerous_extension']),
      ),
    ).toBe(ComposerAttachmentState.Unsupported);
  });

  it('keeps a virus verdict, a scanner outage, a size limit and an unknown refusal as Failed', () => {
    const refused = (status: number, code: string, reasonCodes?: string[]): ApiClientError =>
      new ApiClientError({ message: 'x', status, code, reasonCodes });
    expect(
      classifyUploadError(refused(422, 'FILE_SECURITY_CHECK_FAILED', ['antivirus_scan'])),
    ).toBe(ComposerAttachmentState.Failed);
    expect(
      classifyUploadError(
        refused(422, 'FILE_SECURITY_CHECK_FAILED', [
          'magic_bytes',
          'antivirus_unexpected_response',
        ]),
      ),
    ).toBe(ComposerAttachmentState.Failed);
    expect(
      classifyUploadError(refused(503, 'ANTIVIRUS_UNAVAILABLE', ['antivirus_unavailable'])),
    ).toBe(ComposerAttachmentState.Failed);
    expect(classifyUploadError(refused(413, 'CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE'))).toBe(
      ComposerAttachmentState.Failed,
    );
    expect(classifyUploadError(refused(400, 'SOMETHING_NEW'))).toBe(ComposerAttachmentState.Failed);
  });
});

describe('describeRefusedFile', () => {
  it('calls a file over the cap too large, with the cap in the sentence, and Failed', () => {
    expect(describeRefusedFile({ code: 'too_big', path: ['sizeBytes'] }, t)).toEqual({
      state: ComposerAttachmentState.Failed,
      reason: 'mediaUi.attachmentState.tooLargeReason(50)',
    });
  });

  it('calls an empty file empty, and Failed', () => {
    expect(describeRefusedFile({ code: 'too_small', path: ['sizeBytes'] }, t)).toEqual({
      state: ComposerAttachmentState.Failed,
      reason: 'mediaUi.attachmentState.emptyReason',
    });
  });

  it('keeps a missing or oversized name or type as Unsupported, with no English detail', () => {
    for (const path of ['filename', 'mimeType']) {
      expect(describeRefusedFile({ code: 'too_big', path: [path] }, t)).toEqual({
        state: ComposerAttachmentState.Unsupported,
        reason: null,
      });
    }
    expect(describeRefusedFile(undefined, t).state).toBe(ComposerAttachmentState.Unsupported);
  });
});

describe('video processing cancellation (pack §72)', () => {
  function video(
    ingestionStatus: FileIngestionStatus,
    failureReason: VideoProcessingFailureReason | null = null,
  ) {
    return {
      id: 'file-1',
      filename: 'clip.mp4',
      mimeType: 'video/mp4',
      ingestionStatus,
      extractionError: failureReason === null ? null : 'Processing was cancelled.',
      extractionMetadata: { media: { failureReason } },
    };
  }

  function draftOf(files: ReturnType<typeof video>[] | ReturnType<typeof file>[]) {
    return resolveComposerAttachmentChips({ selectedFileIds: ['file-1'], uploads: [], files })[0];
  }

  it('offers Stop only for a VIDEO still processing', () => {
    expect(draftOf([video(FileIngestionStatus.PROCESSING)])?.canCancelProcessing).toBe(true);
    expect(draftOf([video(FileIngestionStatus.PENDING)])?.canCancelProcessing).toBe(true);
    expect(draftOf([video(FileIngestionStatus.COMPLETED)])?.canCancelProcessing).toBe(false);
    // An audio note transcribing is one short call: no Stop.
    expect(draftOf([file(FileIngestionStatus.PROCESSING)])?.canCancelProcessing).toBe(false);
  });

  it('a video FAILED with PROCESSING_CANCELLED reads Cancelled with its own note, not Failed', () => {
    const cancelled = video(
      FileIngestionStatus.FAILED,
      VideoProcessingFailureReason.PROCESSING_CANCELLED,
    );
    expect(isProcessingCancelled(cancelled)).toBe(true);
    const draft = draftOf([cancelled]);
    expect(draft?.state).toBe(ComposerAttachmentState.Cancelled);
    expect(draft?.canCancelProcessing).toBe(false);
    if (draft === undefined) {
      throw new Error('expected one chip');
    }
    const chip = describeComposerAttachmentChip(draft, t);
    expect(chip.stateLabel).toBe('mediaUi.attachmentState.cancelled');
    expect(chip.note).toBe('mediaUi.attachmentState.cancelledHint');
  });

  it('any other failure stays Failed', () => {
    const failed = video(FileIngestionStatus.FAILED, VideoProcessingFailureReason.PROBE_TIMEOUT);
    expect(isProcessingCancelled(failed)).toBe(false);
    expect(draftOf([failed])?.state).toBe(ComposerAttachmentState.Failed);
  });
});
