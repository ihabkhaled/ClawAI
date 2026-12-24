import Image from 'next/image';

import {
  VIDEO_IN_CHAT_DRAWN_SHOT,
  VIDEO_IN_CHAT_FILMED_SHOT,
} from '@/constants/video-in-chat-marketing.constants';
import type { VideoInChatShowcaseProps } from '@/types/video-in-chat-marketing-content.types';

/** Real screenshots of the video card in chat, with alt text and captions in the visitor's language. */
export function VideoInChatShots({ content }: VideoInChatShowcaseProps): React.ReactElement {
  const shots = [
    {
      ...VIDEO_IN_CHAT_FILMED_SHOT,
      alt: content.filmedShotAlt,
      caption: content.filmedShotCaption,
    },
    { ...VIDEO_IN_CHAT_DRAWN_SHOT, alt: content.drawnShotAlt, caption: content.drawnShotCaption },
  ];

  return (
    <ul className="grid min-w-0 grid-cols-1 items-start gap-8 md:grid-cols-2">
      {shots.map((shot) => (
        <li key={shot.src} className="min-w-0">
          <figure className="flex flex-col gap-3">
            <Image
              src={shot.src}
              alt={shot.alt}
              width={shot.width}
              height={shot.height}
              loading="lazy"
              sizes="(min-width: 768px) 420px, 100vw"
              className="border-border h-auto w-full rounded-xl border"
            />
            <figcaption className="text-muted-foreground text-sm">{shot.caption}</figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}
