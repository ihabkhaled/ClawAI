import { VIDEO_PROJECT_REPLIES } from '../../video-director/constants/video-project-replies.constants';
import type {
  VideoProjectReplies,
  VideoProjectReplyKey,
} from '../../video-director/types/video-project-replies.types';
import { VIDEO_LENGTH_NOTES } from '../constants/video-length-note.constants';
import { MediaGenerationState } from '../enums/media-generation-state.enum';
import type { MediaGenerationRef, VideoToolProject } from '../types/media-tools.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';

/** What a chat model is told when its video call became a project (or was refused as one). */
export function videoToolProject(
  sentence: string,
  generations: readonly MediaGenerationRef[],
): VideoToolProject {
  const planned = generations.length > 0;
  return {
    generations,
    outcome: {
      isError: false,
      content: JSON.stringify({
        kind: 'videoProject',
        status: planned ? MediaGenerationState.IN_PROGRESS : 'not_started',
        message: sentence,
        hint: 'Tell the user this message briefly in their language. Do not call generate_video again.',
      }),
    },
  };
}

/** Why a planned video is not as long as asked. */
export function videoLengthNote(locale: ConfirmationLocale, actual: number, asked: number): string {
  const note = Reflect.get(VIDEO_LENGTH_NOTES, locale) as string;
  return note.replaceAll('{actual}', String(actual)).replaceAll('{asked}', String(asked));
}

/** One platform-written sentence in the user's language, with `{max}` filled in. */
export function videoProjectReply(
  locale: ConfirmationLocale,
  key: VideoProjectReplyKey,
  max: number,
): string {
  const replies = Reflect.get(VIDEO_PROJECT_REPLIES, locale) as VideoProjectReplies;
  return (Reflect.get(replies, key) as string).replaceAll('{max}', String(max));
}
