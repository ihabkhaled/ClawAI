'use client';

import { Button } from '@/components/ui/button';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import { useHighlightClipPlayer } from '@/hooks/highlights/use-highlight-clip-player';
import type { HighlightClipPlayerProps } from '@/types/highlight-component.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/** The one open video. It streams from a signed same-origin URL and never autoplays. */
export function HighlightClipPlayer({ clip }: HighlightClipPlayerProps): React.ReactElement {
  const player = useHighlightClipPlayer(clip);
  const { t } = player;
  return (
    <div className="flex flex-col gap-2" data-testid="highlight-player">
      {player.aspects.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {player.aspects.map((aspect) => (
            <Button
              key={aspect}
              size="sm"
              variant={aspect === player.aspect ? 'default' : 'outline'}
              aria-pressed={aspect === player.aspect}
              onClick={() => player.setAspect(aspect)}
            >
              {t(highlightEnumKey(HighlightEnumSection.ASPECTS, aspect))}
            </Button>
          ))}
        </div>
      ) : null}
      {player.hasError ? (
        <p role="alert" className="text-destructive text-sm">
          {t('highlights.clips.mediaError')}
        </p>
      ) : null}
      {!player.hasError && player.videoUrl !== null ? (
        <video
          key={player.videoUrl}
          className="max-h-[70dvh] w-full rounded-md bg-black"
          src={player.videoUrl}
          controls
          playsInline
          preload="metadata"
          onError={player.onMediaError}
        >
          {/* Never switched on by default: a burned-in clip would show its captions twice. */}
          <track
            kind="captions"
            src={player.captionsUrl ?? undefined}
            srcLang={clip.language}
            label={t('highlights.clips.captionsTrack')}
          />
        </video>
      ) : null}
    </div>
  );
}
