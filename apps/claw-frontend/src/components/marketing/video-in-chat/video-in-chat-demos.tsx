import { MarketingVideo } from '@/components/marketing/shared/marketing-video';
import {
  VIDEO_IN_CHAT_DRAWN_DEMO,
  VIDEO_IN_CHAT_FILMED_DEMO,
  VIDEO_IN_CHAT_REVIEW_DATE,
} from '@/constants/video-in-chat-marketing.constants';
import { MarketingVideoKind } from '@/enums/marketing-video-kind.enum';
import { getSiteUrl } from '@/lib/site/site-config';
import type { VideoInChatShowcaseProps } from '@/types/video-in-chat-marketing-content.types';
import { parseClockSeconds, toAbsoluteSiteUrl } from '@/utilities/marketing-videos.utility';
import { buildVideoObjectsJsonLd, serializeJsonLd } from '@/utilities/structured-data.utility';

/**
 * The two videos the product made, click-to-play, each with the words it speaks written out under it.
 */
export function VideoInChatDemos({ content }: VideoInChatShowcaseProps): React.ReactElement {
  const siteUrl = getSiteUrl();
  const demos = [
    {
      demo: VIDEO_IN_CHAT_FILMED_DEMO,
      title: content.filmedDemoTitle,
      description: content.filmedDemoBody,
    },
    {
      demo: VIDEO_IN_CHAT_DRAWN_DEMO,
      title: content.drawnDemoTitle,
      description: content.drawnDemoBody,
    },
  ];
  const videoObjects = demos.map(({ demo, title, description }) => ({
    name: title,
    description,
    thumbnailUrl: toAbsoluteSiteUrl(demo.posterSrc, siteUrl),
    contentUrl: toAbsoluteSiteUrl(demo.src, siteUrl),
    uploadDate: VIDEO_IN_CHAT_REVIEW_DATE,
    durationSeconds: parseClockSeconds(demo.durationLabel),
  }));

  return (
    <>
      <script type="application/ld+json">
        {serializeJsonLd(buildVideoObjectsJsonLd(videoObjects))}
      </script>
      <p className="editorial-comparison__body">{content.demoIntro}</p>
      <ul className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-2">
        {demos.map(({ demo, title, description }) => (
          <li key={demo.id} className="flex min-w-0 flex-col gap-3">
            <MarketingVideo
              video={{ ...demo, kind: MarketingVideoKind.LOCAL, title, description }}
            />
            <details className="text-muted-foreground text-sm">
              <summary className="text-foreground min-h-11 cursor-pointer py-3 font-medium">
                {content.transcriptLabel}
              </summary>
              <div lang={demo.spokenLang} dir={demo.spokenDir} className="flex flex-col gap-1">
                {demo.spokenLines.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}
