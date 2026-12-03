import type { HighlightYoutubeVideoView } from '@claw/shared-types';

import { Button } from '@/components/ui/button';
import type { TranslateFunction } from '@/types';
import { formatHighlightTime } from '@/utilities/highlight-format.utility';
import { highlightYoutubeStudioUrl } from '@/utilities/highlight-youtube.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * One of the user's own YouTube videos in the picker: its title and length (no remote image), a button
 * that uses it, and a link to its page in YouTube Studio, where the owner can download the original and
 * use the upload tab when YouTube blocks our server (ADR-260).
 */
export function HighlightOwnVideoRow({
  video,
  onPick,
  t,
}: {
  video: HighlightYoutubeVideoView;
  onPick: (videoId: string) => void;
  t: TranslateFunction;
}): React.ReactElement {
  const studioUrl = highlightYoutubeStudioUrl(video.videoId);
  return (
    <li className="flex items-center justify-between gap-2" data-testid="highlight-own-video-row">
      <Button
        type="button"
        variant="ghost"
        className="h-auto min-w-0 flex-1 flex-col items-start gap-0 px-2 py-1.5 text-start"
        onClick={() => onPick(video.videoId)}
      >
        <span
          dir={resolveTextDirection(video.title)}
          className="line-clamp-2 w-full text-sm font-medium break-words whitespace-normal"
        >
          {video.title}
        </span>
        {video.durationSeconds === null ? null : (
          <span dir="ltr" className="text-muted-foreground text-xs">
            {formatHighlightTime(video.durationSeconds * 1000)}
          </span>
        )}
      </Button>
      {studioUrl === null ? null : (
        <a
          href={studioUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-xs underline"
        >
          {t('highlights.youtube.pickerStudio')}
        </a>
      )}
    </li>
  );
}
