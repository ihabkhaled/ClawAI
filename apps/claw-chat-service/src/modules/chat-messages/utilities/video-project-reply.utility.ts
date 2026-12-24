import { VIDEO_PROJECT_REPLIES } from '../../video-director/constants/video-project-replies.constants';
import type {
  VideoProjectReplies,
  VideoProjectReplyKey,
} from '../../video-director/types/video-project-replies.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';

/** One platform-written sentence in the user's language, with `{max}` filled in. */
export function videoProjectReply(
  locale: ConfirmationLocale,
  key: VideoProjectReplyKey,
  max: number,
): string {
  const replies = Reflect.get(VIDEO_PROJECT_REPLIES, locale) as VideoProjectReplies;
  return (Reflect.get(replies, key) as string).replaceAll('{max}', String(max));
}
