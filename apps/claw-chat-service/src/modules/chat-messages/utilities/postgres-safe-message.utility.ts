import {
  toPostgresSafeJson,
  toPostgresSafeText,
} from '../../../common/utilities/postgres-safe-text.utility';
import { type CreateMessageData } from '../types/chat-messages.types';

/** Content and metadata are repaired once, here, so no writer can store a half emoji or NUL. */
export function toPostgresSafeMessage(data: CreateMessageData): CreateMessageData {
  return {
    ...data,
    content: toPostgresSafeText(data.content),
    ...(data.metadata === undefined ? {} : { metadata: toPostgresSafeJson(data.metadata) }),
  };
}
