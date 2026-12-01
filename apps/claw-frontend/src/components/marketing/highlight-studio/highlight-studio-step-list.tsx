import { HighlightStudioScreenshotFigure } from '@/components/marketing/highlight-studio/highlight-studio-screenshot-figure';
import type { HighlightStudioStepListProps } from '@/types/highlight-studio-marketing.types';

/** The numbered steps, each followed by its screenshot, in the editorial vocabulary. */
export function HighlightStudioStepList({
  steps,
}: HighlightStudioStepListProps): React.ReactElement {
  return (
    <ol className="editorial-comparison__steps">
      {steps.map((step) => (
        <li key={step.title} className="editorial-comparison__list-item">
          <strong>{step.title}</strong>
          <span>{step.body}</span>
          <HighlightStudioScreenshotFigure screenshot={step.screenshot} alt={step.title} />
        </li>
      ))}
    </ol>
  );
}
