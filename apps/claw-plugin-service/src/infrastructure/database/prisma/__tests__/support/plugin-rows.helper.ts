import { randomUUID } from 'node:crypto';

import { type PrismaService } from '../../prisma.service';

// Made-up rows for the repository specs. Every id is new, so specs can share one database.
export const uid = (prefix: string): string => `${prefix}-${randomUUID()}`;

export type CatalogRow = { entryId: string; versionId: string; slug: string };

/** A published curated platform with one version and one tool per name. */
export async function catalogRow(
  prisma: PrismaService,
  options: { slug?: string; featured?: boolean; tools?: string[]; published?: boolean } = {},
): Promise<CatalogRow> {
  const slug = options.slug ?? uid('platform');
  const entry = await prisma.orm.public.PluginCatalogEntry.create({
    slug,
    source: 'CURATED_MCP',
    status: options.published === false ? 'DRAFT' : 'PUBLISHED',
    category: 'dev',
    publisher: 'acme',
    iconKey: 'icon',
    translations: { en: { name: slug } },
    featured: options.featured ?? false,
  });
  const version = await prisma.orm.public.PluginVersion.create({
    entryId: entry.id,
    version: '1.0.0',
    runtimeKind: 'MCP_REMOTE',
    manifest: { slug },
    manifestHash: 'hash',
  });
  for (const name of options.tools ?? []) {
    await prisma.orm.public.PluginTool.create({ versionId: version.id, name, riskLevel: 'READ' });
  }
  await prisma.orm.public.PluginCatalogEntry.where({ id: entry.id }).updateFirst({
    currentVersionId: version.id,
  });
  return { entryId: entry.id, versionId: version.id, slug };
}

export async function installRow(
  prisma: PrismaService,
  userId: string,
  catalog: CatalogRow,
): Promise<string> {
  const install = await prisma.orm.public.PluginInstall.create({
    userId,
    pluginId: catalog.entryId,
    versionId: catalog.versionId,
  });
  return install.id;
}

export async function serverRow(
  prisma: PrismaService,
  ownerUserId: string,
  overrides: {
    status?: 'PENDING_APPROVAL' | 'APPROVED' | 'NEEDS_REVIEW' | 'DISABLED';
    createdAt?: Date;
  } = {},
): Promise<{ id: string; urlHost: string }> {
  const urlHost = `${randomUUID()}.example`;
  const server = await prisma.orm.public.McpServer.create({
    ownerUserId,
    slug: uid('server'),
    name: 'My server',
    url: `https://${urlHost}/mcp`,
    urlHost,
    authKind: 'OAUTH2_PKCE',
    status: overrides.status ?? 'PENDING_APPROVAL',
    ...(overrides.createdAt === undefined ? {} : { createdAt: overrides.createdAt }),
  });
  return { id: server.id, urlHost };
}
