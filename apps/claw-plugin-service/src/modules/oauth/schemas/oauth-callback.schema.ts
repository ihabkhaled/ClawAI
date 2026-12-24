import { z } from 'zod';

import {
  OAUTH_ISSUER_VALUE_MAX,
  OAUTH_QUERY_VALUE_MAX,
  OAUTH_STATE_VALUE_MAX,
} from '../constants/oauth.constants';

/** The provider's redirect. Unknown parameters are ignored; a repeated one fails the string check. */
export const oauthCallbackQuerySchema = z.object({
  state: z.string().min(1).max(OAUTH_STATE_VALUE_MAX),
  code: z.string().min(1).max(OAUTH_QUERY_VALUE_MAX).optional(),
  error: z.string().max(OAUTH_QUERY_VALUE_MAX).optional(),
  iss: z.string().max(OAUTH_ISSUER_VALUE_MAX).optional(),
});
