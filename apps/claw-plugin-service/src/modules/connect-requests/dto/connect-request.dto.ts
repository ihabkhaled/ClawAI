import { z } from 'zod';

import { ConnectChoiceKind } from '../../../common/enums/connect-choice.enum';
import { SLUG_PATTERN } from '../../catalog/constants/catalog.constants';
import { SURFACE_PATTERN } from '../../runtime/constants/runtime.constants';
import { CONNECT_ID_MAX, CONNECT_WAIT_MAX_MS } from '../constants/connect-requests.constants';

export const connectRequestIdSchema = z.string().uuid();

export const connectDecisionBodySchema = z.strictObject({
  choice: z.nativeEnum(ConnectChoiceKind),
});
export type ConnectDecisionBody = z.infer<typeof connectDecisionBodySchema>;

export const connectListQuerySchema = z.object({
  conversationId: z.string().min(1).max(CONNECT_ID_MAX).optional(),
});
export type ConnectListQuery = z.infer<typeof connectListQuerySchema>;

const ownerId = z.string().min(1).max(CONNECT_ID_MAX);

/** POST /internal/plugins/connect-requests: chat-service raises the card for the message's owner. */
export const connectCreateBodySchema = z.strictObject({
  userId: ownerId,
  slug: z.string().regex(SLUG_PATTERN),
  conversationId: z.string().min(1).max(CONNECT_ID_MAX),
  messageId: z.string().min(1).max(CONNECT_ID_MAX).optional(),
  surface: z.string().regex(SURFACE_PATTERN).default('chat'),
});
export type ConnectCreateBody = z.infer<typeof connectCreateBodySchema>;

/** POST /internal/plugins/connect-requests/:id/wait. */
export const connectWaitBodySchema = z.strictObject({
  userId: ownerId,
  waitMs: z.number().int().min(0).max(CONNECT_WAIT_MAX_MS).default(CONNECT_WAIT_MAX_MS),
});
export type ConnectWaitBody = z.infer<typeof connectWaitBodySchema>;

/** POST /internal/plugins/platforms/candidates. */
export const platformCandidatesBodySchema = z.strictObject({
  userId: ownerId,
  conversationId: z.string().min(1).max(CONNECT_ID_MAX).optional(),
});
export type PlatformCandidatesBody = z.infer<typeof platformCandidatesBodySchema>;
