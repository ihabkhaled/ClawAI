import { Download } from 'lucide-react';

import { VIDEO_PROJECT_DOWNLOAD_FILENAME } from '@/constants/video-project.constants';
import { useVideoPosterFrame } from '@/hooks/chat/use-video-poster-frame';
import { useTranslation } from '@/lib/i18n';
import type { VideoProjectPlayerProps } from '@/types/video-project.types';
import { formatVideoProjectDuration } from '@/utilities/video-project.utility';

export function VideoProjectPlayer({
  project,
  videoSrc,
  captionsSrc,
  isPending,
}: VideoProjectPlayerProps): React.ReactElement {
  const { t } = useTranslation();
  const poster = useVideoPosterFrame(videoSrc);
  if (videoSrc === null && isPending) {
    return (
      <div role="status" className="text-muted-foreground text-xs break-words">
        {t('videoProject.player.preparing')}
      </div>
    );
  }
  if (videoSrc === null) {
    return (
      <div role="alert" className="text-muted-foreground text-xs break-words">
        {t('videoProject.player.loadFailed')}
      </div>
    );
  }
  const final = project.final;
  return (
    <div className="flex flex-col gap-2">
      <video
        aria-label={project.title ?? t('videoProject.player.label')}
        className="max-h-[70vh] w-full max-w-full rounded-lg bg-black"
        controls
        data-testid="video-project-player"
        dir="ltr"
        playsInline
        poster={poster ?? undefined}
        preload="metadata"
        src={videoSrc}
      >
        <track
          kind="captions"
          label={t('videoProject.player.captions')}
          src={captionsSrc ?? undefined}
          srcLang={project.captionsLanguage}
          default={captionsSrc !== null}
        />
      </video>
      <div className="flex flex-wrap items-center gap-2">
        <a
          className="hover:bg-muted touch:min-h-11 focus-visible:ring-ring flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs focus-visible:ring-2 focus-visible:outline-none"
          download={VIDEO_PROJECT_DOWNLOAD_FILENAME}
          href={videoSrc}
        >
          <Download className="h-3 w-3" aria-hidden="true" />
          {t('videoProject.actions.download')}
        </a>
        {final ? (
          <span className="text-muted-foreground text-xs">
            {t('videoProject.player.details', {
              height: final.height,
              duration: formatVideoProjectDuration(final.seconds),
            })}
          </span>
        ) : null}
      </div>
    </div>
  );
}
