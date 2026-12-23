import { ProgressActorType, StreamEventType } from '../../../common/enums';
import type { ChatStreamService } from '../../chat-messages/services/chat-stream.service';
import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import type { FileStepSink } from '../types/file-job.types';
import { fileStepLabel } from './file-step-label.utility';

/**
 * The steps of file work as stages of the progress panel, through the stream every other stage uses. One
 * stage per step: the panel updates it by its id, so a step that starts again is the same line.
 */
export function fileStepSink(
  stream: Pick<ChatStreamService, 'emitProgressStage'>,
  threadId: string,
  locale: ConfirmationLocale,
): FileStepSink {
  return (step, state) =>
    stream.emitProgressStage(threadId, StreamEventType.RESPONSE_STREAMING, {
      label: fileStepLabel(step, locale),
      description: '',
      actorType: ProgressActorType.SYSTEM,
      actorName: 'Files',
      stageId: `file-turn:${step}`,
      status: state,
    });
}
