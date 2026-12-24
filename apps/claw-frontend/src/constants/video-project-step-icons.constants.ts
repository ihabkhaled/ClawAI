import { Check, Circle, Loader2, Minus, XCircle } from 'lucide-react';

import { VideoProjectStepStatus } from '@/enums/video-project.enum';

export const VIDEO_PROJECT_STEP_ICONS = {
  [VideoProjectStepStatus.PENDING]: Circle,
  [VideoProjectStepStatus.RUNNING]: Loader2,
  [VideoProjectStepStatus.DONE]: Check,
  [VideoProjectStepStatus.FAILED]: XCircle,
  [VideoProjectStepStatus.SKIPPED]: Minus,
};
