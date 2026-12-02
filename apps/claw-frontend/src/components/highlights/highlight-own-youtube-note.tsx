import Link from 'next/link';

import { HIGHLIGHTS_PANEL_PARAM, HIGHLIGHTS_YOUTUBE_PANEL } from '@/constants/highlight.constants';
import { ROUTES } from '@/constants/routes.constants';
import type { TranslateFunction } from '@/types';

/**
 * Shown above the clips of a YouTube-link job when no YouTube channel is connected: clips of the
 * user's own videos can be uploaded once their channel is connected (ADR-258).
 */
export function HighlightOwnYoutubeNote({ t }: { t: TranslateFunction }): React.ReactElement {
  return (
    <p className="text-muted-foreground text-sm" data-testid="highlight-own-youtube-note">
      <Link
        className="underline"
        href={`${ROUTES.HIGHLIGHTS}?${HIGHLIGHTS_PANEL_PARAM}=${HIGHLIGHTS_YOUTUBE_PANEL}`}
      >
        {t('highlights.publication.connectOwnChannel')}
      </Link>
    </p>
  );
}
