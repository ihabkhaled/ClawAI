import type { CreateMessageDto } from '../dto/create-message.dto';

/** A send, with what the server itself worked out about it. A client cannot set the extra field. */
export type SentMessageDto = CreateMessageDto & {
  answersArchivePassword?: boolean;
};
