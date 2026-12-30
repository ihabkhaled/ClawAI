import { QuestionPanelForm } from '@/components/chat/questions/question-panel-form';
import type { QuestionPanelProps } from '@/types/question-set.types';

/** The panel docked above the composer while the latest answer is waiting for choices. */
export function QuestionPanel({
  openSet,
  isBusy,
  onSubmit,
}: QuestionPanelProps): React.ReactElement | null {
  return openSet === null ? null : (
    <QuestionPanelForm
      key={openSet.set.setId}
      openSet={openSet}
      isBusy={isBusy}
      onSubmit={onSubmit}
    />
  );
}
