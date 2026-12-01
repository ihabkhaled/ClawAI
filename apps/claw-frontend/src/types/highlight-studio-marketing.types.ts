import type { Locale } from '@/enums/locale.enum';
import type { HighlightStudioMarketingItem } from '@/types/highlight-studio-marketing-content.types';

/** One real capture of the app in `public/`, with its pixel size so the box is reserved. */
export type HighlightStudioScreenshot = {
  src: string;
  width: number;
  height: number;
  /** A phone-width capture (one clip card): never stretched past its own width. */
  isNarrow: boolean;
};

/** One translated step joined with the screenshot that shows it, if one exists. */
export type HighlightStudioStepView = HighlightStudioMarketingItem & {
  screenshot: HighlightStudioScreenshot | null;
};

export type HighlightStudioStepListProps = {
  steps: ReadonlyArray<HighlightStudioStepView>;
};

export type HighlightStudioScreenshotFigureProps = {
  screenshot: HighlightStudioScreenshot | null;
  /** The translated alt text. */
  alt: string;
  /** Only the picture above the fold: loaded at once, at high priority. */
  isPriority?: boolean;
  caption?: string;
};

export type HighlightStudioTeaserProps = {
  locale: Locale;
};
