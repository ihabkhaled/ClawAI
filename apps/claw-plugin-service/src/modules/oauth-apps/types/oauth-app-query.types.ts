import type { Prisma } from '../../../generated/prisma';
import type { OAUTH_APP_WITH_SLUGS } from '../constants/oauth-apps-query.constants';

export type OAuthAppRow = Prisma.PluginOAuthAppGetPayload<{ include: typeof OAUTH_APP_WITH_SLUGS }>;
