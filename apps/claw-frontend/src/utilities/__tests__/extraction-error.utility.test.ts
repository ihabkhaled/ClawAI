import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { VideoProcessingFailureReason } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import {
  EXTRACTION_ERROR_KEY_BY_PDF_CODE,
  EXTRACTION_ERROR_KEY_BY_VIDEO_REASON,
} from '@/constants/extraction-error.constants';
import { FileIngestionStatus } from '@/enums/file-ingestion-status.enum';
import { MEDIA_UI_TRANSLATIONS } from '@/lib/i18n/locales/media-ui-translations';
import type { ComposerAttachmentFileStatus } from '@/types/composer-attachment.types';
import { extractionErrorDetailKey } from '@/utilities/extraction-error.utility';

function failed(overrides: Partial<ComposerAttachmentFileStatus>): ComposerAttachmentFileStatus {
  return {
    id: 'f1',
    filename: 'clip.mp4',
    ingestionStatus: FileIngestionStatus.FAILED,
    extractionError: 'Some backend English sentence',
    ...overrides,
  };
}

describe('extractionErrorDetailKey', () => {
  it('maps a video failure reason code to its own key', () => {
    expect(
      extractionErrorDetailKey(
        failed({
          extractionMetadata: {
            media: { failureReason: VideoProcessingFailureReason.DURATION_TOO_LONG },
          },
        }),
      ),
    ).toBe('mediaUi.attachmentState.failureDetail.durationTooLong');
  });

  it('maps an archive code prefix to the archive rejection key', () => {
    expect(
      extractionErrorDetailKey(failed({ extractionError: 'ZIP_PATH_TRAVERSAL: ../etc/passwd' })),
    ).toBe('files.archive.rejected.traversal');
  });

  it.each([
    [
      'PDF_EMPTY: The PDF file is empty (0 bytes).',
      'mediaUi.attachmentState.failureDetail.pdfEmpty',
    ],
    [
      'PDF_TEXT_NOT_STORED: The text of this PDF could not be saved.',
      'mediaUi.attachmentState.failureDetail.pdfTextNotStored',
    ],
    [
      'PDF_PASSWORD_PROTECTED: This PDF is password-protected.',
      'mediaUi.attachmentState.failureDetail.pdfPassword',
    ],
  ])('maps the PDF code in %s to its own key, never the English sentence', (error, key) => {
    expect(extractionErrorDetailKey(failed({ extractionError: error }))).toBe(key);
  });

  it('shows the plan limit message for a recording refused at the monthly limit', () => {
    // The exact sentence file-service stores, read from its source so the two cannot drift apart.
    const source = readFileSync(
      resolve(
        __dirname,
        '../../../../claw-file-service/src/modules/files/constants/transcription-payg.constants.ts',
      ),
      'utf8',
    );
    const sentence = /TRANSCRIPTION_PLAN_LIMIT_MESSAGE =\s*"([^"]+)";/u.exec(source)?.[1];

    expect(sentence).toBeTruthy();
    expect(extractionErrorDetailKey(failed({ extractionError: sentence }))).toBe(
      'chat.errors.planUsageLimitReached',
    );
  });

  it('keeps a PDF library sentence without a code on the generic key', () => {
    expect(extractionErrorDetailKey(failed({ extractionError: 'Invalid PDF structure.' }))).toBe(
      'mediaUi.attachmentState.failureDetail.generic',
    );
  });

  it('falls back to the generic key for an unknown or missing code', () => {
    expect(extractionErrorDetailKey(failed({}))).toBe(
      'mediaUi.attachmentState.failureDetail.generic',
    );
    expect(extractionErrorDetailKey(failed({ extractionError: null }))).toBe(
      'mediaUi.attachmentState.failureDetail.generic',
    );
  });

  it('names an ended trial from the stored code, in the reader language', () => {
    expect(extractionErrorDetailKey(failed({ extractionError: 'PLAN_TRIAL_EXPIRED' }))).toBe(
      'chat.errors.planTrialExpired',
    );
  });

  it('every mapped key resolves to a real, non-English-placeholder string in all 13 locales', () => {
    const keys = [
      ...EXTRACTION_ERROR_KEY_BY_VIDEO_REASON.values(),
      ...EXTRACTION_ERROR_KEY_BY_PDF_CODE.values(),
      'mediaUi.attachmentState.failureDetail.generic',
    ];
    const english = MEDIA_UI_TRANSLATIONS.en.attachmentState.failureDetail;
    for (const [locale, dictionary] of Object.entries(MEDIA_UI_TRANSLATIONS)) {
      const details: Record<string, string> = dictionary.attachmentState.failureDetail;
      for (const key of keys) {
        const leaf = key.split('.').at(-1) ?? '';
        expect(details[leaf], `${locale}.${leaf}`).toBeTruthy();
        if (locale !== 'en') {
          expect(details[leaf], `${locale}.${leaf} is English`).not.toBe(
            (english as Record<string, string>)[leaf],
          );
        }
      }
    }
  });
});
