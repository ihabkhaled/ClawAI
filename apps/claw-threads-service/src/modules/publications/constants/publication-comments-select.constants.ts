import { PublicationCommentStatus } from '../../../generated/prisma';

/**
 * The columns a comment view needs, beside its mention names and the parent's status. Ids of people
 * stay server-side.
 */
export const COMMENT_COLUMNS = [
  'id',
  'parentId',
  'rootId',
  'authorId',
  'replyToUserId',
  'content',
  'status',
  'createdAt',
] as const;

export const VISIBLE_COMMENT = PublicationCommentStatus.VISIBLE;
