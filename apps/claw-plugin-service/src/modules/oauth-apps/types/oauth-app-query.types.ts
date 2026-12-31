import type { PluginOAuthApp, PluginOAuthAppSlug } from '../../../generated/prisma';

export type OAuthAppRow = PluginOAuthApp & {
  slugs: ReadonlyArray<Pick<PluginOAuthAppSlug, 'slug'>>;
};
