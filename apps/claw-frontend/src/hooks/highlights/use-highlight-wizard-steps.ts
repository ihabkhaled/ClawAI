import { useCallback, useEffect, useRef, useState } from 'react';

import { HIGHLIGHT_WIZARD_STEPS } from '@/constants/highlight-wizard.constants';
import { HighlightWizardStep } from '@/enums/highlight.enum';

/** Which of the four steps is open. Moving or jumping focuses the new step's heading. */
export function useHighlightWizardSteps(): {
  step: HighlightWizardStep;
  stepIndex: number;
  headingRef: (node: HTMLHeadingElement | null) => void;
  move: (delta: number) => void;
  goTo: (step: HighlightWizardStep) => void;
} {
  const [stepIndex, setStepIndex] = useState(0);
  const [heading, setHeading] = useState<HTMLHeadingElement | null>(null);
  const hasMoved = useRef(false);

  useEffect(() => {
    if (hasMoved.current) {
      heading?.focus();
    }
  }, [heading, stepIndex]);

  const move = useCallback((delta: number): void => {
    hasMoved.current = true;
    setStepIndex((index) =>
      Math.min(Math.max(index + delta, 0), HIGHLIGHT_WIZARD_STEPS.length - 1),
    );
  }, []);

  const goTo = useCallback((step: HighlightWizardStep): void => {
    hasMoved.current = true;
    setStepIndex(
      Math.max(
        HIGHLIGHT_WIZARD_STEPS.findIndex((item) => item.step === step),
        0,
      ),
    );
  }, []);

  return {
    step: HIGHLIGHT_WIZARD_STEPS[stepIndex]?.step ?? HighlightWizardStep.SOURCE,
    stepIndex,
    headingRef: useCallback((node: HTMLHeadingElement | null) => setHeading(node), []),
    move,
    goTo,
  };
}
