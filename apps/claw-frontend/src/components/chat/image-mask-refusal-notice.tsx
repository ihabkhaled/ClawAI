'use client';

import { ImageOff } from 'lucide-react';

import { useTranslation } from '@/lib/i18n';
import type { ImageMaskRefusalNoticeProps } from '@/types/image-mask-editor.types';
import { imageRefusalTextFor } from '@/utilities/image-mask-refusal.utility';

/**
 * The reply when a picture request was refused (image-service 422 or 503): the mask
 * did not fit the image, the model cannot take a mask, too many pictures were attached
 * (the maximum is named) or pictures are switched off. Shown in the transcript,
 * translated, replacing the English fallback chat-service stores.
 */
export function ImageMaskRefusalNotice({
  code,
  max,
}: ImageMaskRefusalNoticeProps): React.ReactElement {
  const { t } = useTranslation();
  const { key, params } = imageRefusalTextFor(code, max ?? null);
  const body = t(key, params);

  return (
    <section
      role="status"
      className="border-warning/40 bg-warning/5 flex items-start gap-3 rounded-lg border border-dashed p-4"
      data-testid="image-mask-refusal-notice"
    >
      <ImageOff className="text-warning mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t('chat.maskEdit.refusal.title')}</p>
        <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{body}</p>
      </div>
    </section>
  );
}
