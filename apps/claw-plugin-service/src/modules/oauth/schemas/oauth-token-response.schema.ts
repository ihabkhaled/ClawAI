import { z } from 'zod';

import {
  OAUTH_EXPIRES_IN_MAX_SECONDS,
  OAUTH_TOKEN_MAX_LENGTH,
  OAUTH_TOKEN_PATTERN,
} from '../constants/oauth.constants';

/** A token is going into a request header, so it must be printable and bounded. */
const token = z.string().min(1).max(OAUTH_TOKEN_MAX_LENGTH).regex(OAUTH_TOKEN_PATTERN);

export const oauthTokenResponseSchema = z.object({
  access_token: token,
  token_type: z
    .string()
    .refine((value) => value.toLowerCase() === 'bearer', 'only bearer tokens are supported')
    .optional(),
  refresh_token: token.optional(),
  expires_in: z.coerce.number().int().positive().max(OAUTH_EXPIRES_IN_MAX_SECONDS).optional(),
});

export const oauthTokenErrorSchema = z.object({ error: z.string() });
