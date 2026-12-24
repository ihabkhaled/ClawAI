'use client';

import { ImageOff, ShieldAlert } from 'lucide-react';

import { ImageMaskRefusalCode } from '@/enums/image-mask-refusal-code.enum';
import { useTranslation } from '@/lib/i18n';
import type { ImageMaskRefusalNoticeProps } from '@/types/image-mask-editor.types';
import { imageRefusalTextFor } from '@/utilities/image-mask-refusal.utility';

/**
 * The reply when a media request was refused (image-service 422 or 503): for a picture,
 * the mask did not fit, the model cannot take a mask, too many pictures were attached
 * (the maximum is named) or pictures are switched off; for a picture, video, voice or
 * music, the content check refused it or could not answer. Shown in the transcript,
 * translated, replacing the English fallback chat-service stores.
 */
export function ImageMaskRefusalNotice({
  code,
  max,
  afterResult,
}: ImageMaskRefusalNoticeProps): React.ReactElement {
  const { t } = useTranslation();
  const { key, params } = imageRefusalTextFor(code, max ?? null, afterResult === true);
  const body = t(key, params);
  // A voice or a song is not a picture, so the content check gets a neutral icon.
  const Icon =
    code === ImageMaskRefusalCode.ContentNotAllowed ||
    code === ImageMaskRefusalCode.ContentCheckUnavailable
      ? ShieldAlert
      : ImageOff;

  return (
    <section
      role="status"
      className="border-warning/40 bg-warning/5 flex items-start gap-3 rounded-lg border border-dashed p-4"
      data-testid="image-mask-refusal-notice"
    >
      <Icon className="text-warning mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {t(
            afterResult === true
              ? 'chat.maskEdit.refusal.afterResultTitle'
              : 'chat.maskEdit.refusal.title',
          )}
        </p>
        <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{body}</p>
      </div>
    </section>
  );
}
