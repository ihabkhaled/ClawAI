import {
  HIGHLIGHT_GOOGLE_ACCESS_URL,
  HIGHLIGHT_GOOGLE_PRIVACY_URL,
  HIGHLIGHT_YOUTUBE_TERMS_URL,
} from '@/constants/highlight.constants';
import type { HighlightTermsNoticeProps } from '@/types/highlight-component.types';

/** What YouTube requires beside every connect or upload button. */
export function HighlightTermsNotice({ t }: HighlightTermsNoticeProps): React.ReactElement {
  return (
    <div className="text-muted-foreground space-y-1 text-xs">
      <p>{t('highlights.publish.termsNotice')}</p>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <a
          className="touch:inline-flex touch:min-h-11 touch:items-center underline"
          href={HIGHLIGHT_YOUTUBE_TERMS_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('highlights.publish.termsLink')}
        </a>
        <a
          className="touch:inline-flex touch:min-h-11 touch:items-center underline"
          href={HIGHLIGHT_GOOGLE_PRIVACY_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('highlights.publish.privacyLink')}
        </a>
        <a
          className="touch:inline-flex touch:min-h-11 touch:items-center underline"
          href={HIGHLIGHT_GOOGLE_ACCESS_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('highlights.publish.accessLink')}
        </a>
      </p>
    </div>
  );
}
