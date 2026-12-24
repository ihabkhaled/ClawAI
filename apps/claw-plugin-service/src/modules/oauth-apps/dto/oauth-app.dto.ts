import { z } from 'zod';

import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { SLUG_PATTERN } from '../../catalog/constants/catalog.constants';
import { EGRESS_URL_MAX_LENGTH } from '../../egress/constants/egress.constants';
import { OAUTH_CLIENT_ID_PATTERN } from '../../oauth/constants/oauth.constants';
import {
  OAUTH_APP_NAME_PATTERN,
  OAUTH_APP_PARAM_KEY_PATTERN,
  OAUTH_APP_PARAM_VALUE_PATTERN,
  OAUTH_APP_PARAMS_MAX,
  OAUTH_APP_RESERVED_PARAMS,
  OAUTH_APP_SECRET_MAX,
  OAUTH_APP_SEPARATOR_PATTERN,
  OAUTH_APP_SLUGS_MAX,
} from '../constants/oauth-apps.constants';

export const oauthAppNameSchema = z.string().regex(OAUTH_APP_NAME_PATTERN);

const url = z.string().max(EGRESS_URL_MAX_LENGTH);

const extraParams = z
  .record(
    z.string().regex(OAUTH_APP_PARAM_KEY_PATTERN),
    z.string().regex(OAUTH_APP_PARAM_VALUE_PATTERN),
  )
  .refine((params) => Object.keys(params).length <= OAUTH_APP_PARAMS_MAX, 'too many parameters')
  .refine(
    (params) => Object.keys(params).every((key) => !OAUTH_APP_RESERVED_PARAMS.has(key)),
    'a reserved parameter cannot be set',
  );

/**
 * The write-only body of PUT /plugins/admin/oauth-apps/:name. `clientSecret` is optional: leaving it out
 * keeps the stored one, and `clearSecret` removes it. No message here quotes a value.
 */
export const putOAuthAppBodySchema = z
  .strictObject({
    clientId: z.string().regex(OAUTH_CLIENT_ID_PATTERN),
    clientSecret: z.string().min(1).max(OAUTH_APP_SECRET_MAX).optional(),
    clearSecret: z.boolean().default(false),
    tokenAuthMethod: z.enum(OAuthTokenAuthMethod).default(OAuthTokenAuthMethod.CLIENT_SECRET_POST),
    scopeSeparator: z.string().regex(OAUTH_APP_SEPARATOR_PATTERN).default(' '),
    extraAuthorizeParams: extraParams.default({}),
    usePkce: z.boolean().default(true),
    authorizeUrl: url.nullable().default(null),
    tokenUrl: url.nullable().default(null),
    revocationUrl: url.nullable().default(null),
    slugs: z.array(z.string().regex(SLUG_PATTERN)).max(OAUTH_APP_SLUGS_MAX).default([]),
  })
  .refine((body) => !(body.clearSecret && body.clientSecret !== undefined), {
    message: 'send a secret or clear it, not both',
    path: ['clearSecret'],
  });

export type PutOAuthAppBody = z.infer<typeof putOAuthAppBodySchema>;
