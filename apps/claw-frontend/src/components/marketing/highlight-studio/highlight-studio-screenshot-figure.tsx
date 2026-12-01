import Image from 'next/image';

import type { HighlightStudioScreenshotFigureProps } from '@/types/highlight-studio-marketing.types';

/**
 * One real screenshot of the app. Width and height come from the constant, so the box is reserved
 * before the file loads. It loads lazily unless it is the picture above the fold. Renders nothing for
 * a step with no screenshot.
 */
export function HighlightStudioScreenshotFigure({
  screenshot,
  alt,
  isPriority = false,
  caption,
}: HighlightStudioScreenshotFigureProps): React.ReactElement | null {
  if (screenshot === null) {
    return null;
  }

  return (
    <figure className={screenshot.isNarrow ? 'mt-4 w-full max-w-[22rem]' : 'mt-4 w-full max-w-3xl'}>
      <Image
        src={screenshot.src}
        width={screenshot.width}
        height={screenshot.height}
        alt={alt}
        sizes={screenshot.isNarrow ? '352px' : '(min-width: 800px) 768px, 100vw'}
        priority={isPriority}
        loading={isPriority ? undefined : 'lazy'}
        className="border-border bg-muted h-auto w-full rounded-lg border shadow-sm"
      />
      {caption === undefined ? null : (
        <figcaption className="text-muted-foreground mt-2 text-sm">{caption}</figcaption>
      )}
    </figure>
  );
}
