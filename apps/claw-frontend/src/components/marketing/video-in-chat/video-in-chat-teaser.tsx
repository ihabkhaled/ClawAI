import Link from 'next/link';

import { buttonVariants } from '@/components/ui/button';
import {
  VIDEO_IN_CHAT_MARKETING_PATH,
  VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED,
} from '@/constants/video-in-chat-marketing.constants';
import type { VideoInChatTeaserProps } from '@/types/video-in-chat-marketing-content.types';
import { localisePath } from '@/utilities/locale.utility';
import { getVideoInChatMarketingContent } from '@/utilities/video-in-chat-marketing-content.utility';

/**
 * The band that leads to the video-in-chat page, on the features hub and the pricing page. Server
 * components only: it reads the 13-language page copy, which must not reach the client bundle (rules/47).
 */
export function VideoInChatTeaser({ locale }: VideoInChatTeaserProps): React.ReactElement | null {
  if (!VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED) {
    return null;
  }
  const content = getVideoInChatMarketingContent(locale);

  return (
    <section
      aria-labelledby="video-in-chat-teaser"
      className="border-border bg-card mx-auto my-10 w-full max-w-5xl rounded-xl border p-6 sm:p-8"
    >
      <p className="text-primary text-xs font-semibold tracking-wide uppercase">
        {content.eyebrow}
      </p>
      <h2 id="video-in-chat-teaser" className="text-foreground mt-2 text-2xl font-bold">
        {content.title}
      </h2>
      <p className="text-muted-foreground mt-3">{content.teaserBody}</p>
      <Link
        href={localisePath(VIDEO_IN_CHAT_MARKETING_PATH, locale)}
        className={buttonVariants({
          variant: 'outline',
          className: 'mt-5 h-auto min-h-11 whitespace-normal',
        })}
      >
        {content.teaserCta}
      </Link>
    </section>
  );
}
