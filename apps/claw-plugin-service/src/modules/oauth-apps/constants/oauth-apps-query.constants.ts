export const OAUTH_APP_WITH_SLUGS = {
  slugs: { select: { slug: true }, orderBy: { slug: 'asc' } },
} as const;
