import { VIDEO_PROJECT_STEP_ICONS } from '@/constants/video-project-step-icons.constants';
import { VideoProjectStepStatus } from '@/enums/video-project.enum';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { VideoProjectStepView } from '@/types/video-project.types';

export function VideoProjectSteps({
  steps,
}: {
  steps: VideoProjectStepView[];
}): React.ReactElement {
  const { t } = useTranslation();
  return (
    <ol className="flex flex-col gap-1.5" data-testid="video-project-steps">
      {steps.map((step) => {
        const Icon = VIDEO_PROJECT_STEP_ICONS[step.status];
        return (
          <li key={step.key} className="flex items-center gap-2 text-xs">
            <Icon
              aria-hidden="true"
              className={cn(
                'h-3.5 w-3.5 shrink-0',
                step.status === VideoProjectStepStatus.RUNNING &&
                  'animate-spin motion-reduce:animate-none',
                step.status === VideoProjectStepStatus.FAILED && 'text-destructive',
                step.status === VideoProjectStepStatus.DONE && 'text-primary',
              )}
            />
            <span className="min-w-0 flex-1 break-words">
              {t(`videoProject.steps.${step.key}`)}
            </span>
            <span className="text-muted-foreground shrink-0">
              {t(`videoProject.stepStatus.${step.status}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
