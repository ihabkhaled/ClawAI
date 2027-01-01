import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { InstallStatus } from '../../../common/enums/install-status.enum';
import { McpTransport } from '../../../common/enums/mcp-transport.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { InstallSecretsRepository } from '../../installs/repositories/install-secrets.repository';
import { InstallToolsRepository } from '../../runtime/repositories/install-tools.repository';
import { InvokeTargetManager } from '../../runtime/managers/invoke-target.manager';
import { MCP_REMOTE_INPUT } from '../../runtime/__tests__/runtime-fixtures';
import { type InstallTargetRecord } from '../../runtime/types/target-record.types';
import { ConnectionPresenterManager } from '../managers/connection-presenter.manager';
import { PlatformReadinessManager } from '../managers/platform-readiness.manager';
import { PlatformConnectionsRepository } from '../repositories/platform-connections.repository';
import { PlatformConnectionsService } from '../services/platform-connections.service';
import { MemoryPermissionDb } from './memory-permission-db';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const ME = 'user-me';
const TOOL = {
  title: 'A tool',
  description: 'Does a thing.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  scopes: [],
};

function manifestWith(risks: Record<string, RiskLevel>) {
  return {
    ...MCP_REMOTE_INPUT,
    slug: 'vendor',
    runtime: {
      kind: RuntimeKind.MCP_REMOTE,
      server: {
        url: 'https://mcp.vendor.example.com/mcp',
        transport: McpTransport.STREAMABLE_HTTP,
      },
    },
    auth: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization' },
    tools: Object.entries(risks).map(([name, riskLevel]) => ({ ...TOOL, name, riskLevel })),
  };
}

/** The real repository, service, presenter and target resolver over an in-memory copy of the tables. */
function build(risks: Record<string, RiskLevel>) {
  const db = new MemoryPermissionDb();
  const state = { risks };
  const repository = new PlatformConnectionsRepository(prismaDouble(db));
  const entry = () => ({
    id: 'entry-1',
    slug: 'vendor',
    category: 'dev',
    iconKey: 'plug',
    translations: {},
    manifest: manifestWith(state.risks),
    disabledTools: [],
  });
  vi.spyOn(repository, 'findConnectable').mockImplementation(async () => [entry()]);
  const service = new PlatformConnectionsService(
    repository,
    new PlatformReadinessManager(repository),
    new ConnectionPresenterManager(),
    { refresh: vi.fn() } as never,
    { revokeAtProvider: vi.fn() } as never,
    { loadConnectionsListMax: vi.fn(async () => 100) } as never,
  );
  const targets = {
    findInstall: vi.fn(async (): Promise<InstallTargetRecord> => ({
      installId: db.installId,
      pluginId: 'entry-1',
      status: InstallStatus.ENABLED,
      settings: {},
      slug: 'vendor',
      catalogStatus: CatalogStatus.PUBLISHED,
      globallyEnabled: true,
      runtimeKind: RuntimeKind.MCP_REMOTE,
      manifest: manifestWith(state.risks),
      disabledTools: [],
      credential: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization', ciphertext: 'x' },
      consents: db.consentRules().map((row) => ({
        toolName: row.toolName,
        level: RiskLevel[row.level as keyof typeof RiskLevel],
      })),
      permissions: db.permissionRules().map((row) => ({
        toolName: row.toolName,
        risk: row.risk === null ? null : RiskLevel[row.risk as keyof typeof RiskLevel],
        permission: ToolPermission[row.permission as keyof typeof ToolPermission],
        grantedRisk:
          row.grantedRisk === null ? null : RiskLevel[row.grantedRisk as keyof typeof RiskLevel],
      })),
    })),
    findServer: vi.fn(),
  };
  const manager = new InvokeTargetManager(targets as never);
  const grantedFor = async (toolName: string) =>
    (await manager.resolve(ME, { installId: db.installId, toolName } as never)).target
      .consentGranted;
  const viewOf = async (toolName: string) =>
    (await service.list(ME, true, 'en' as never))[0]?.tools.find((tool) => tool.name === toolName)
      ?.permission;
  return { db, service, grantedFor, viewOf, state };
}

const RISKS = { search: RiskLevel.READ, create_issue: RiskLevel.WRITE };

describe('H1: one tool set to Ask beats its class set to Always', () => {
  it('asks for the tool, and says Ask on the screen, while the class stays Always', async () => {
    const { service, grantedFor, viewOf } = build(RISKS);
    await service.setPermission(ME, 'vendor', {
      risk: RiskLevel.WRITE,
      permission: ToolPermission.ALWAYS,
      confirmDestructive: false,
    });
    expect(await grantedFor('create_issue')).toBe(true);

    await service.setPermission(ME, 'vendor', {
      toolName: 'create_issue',
      permission: ToolPermission.ASK,
      confirmDestructive: false,
    });

    expect(await grantedFor('create_issue')).toBe(false);
    expect(await viewOf('create_issue')).toBe(ToolPermission.ASK);
  });

  it('puts the tool back under its class when the class is then changed, not before', async () => {
    const { service, grantedFor } = build(RISKS);
    await service.setPermission(ME, 'vendor', {
      toolName: 'create_issue',
      permission: ToolPermission.ASK,
      confirmDestructive: false,
    });
    await service.setPermission(ME, 'vendor', {
      risk: RiskLevel.WRITE,
      permission: ToolPermission.ALWAYS,
      confirmDestructive: false,
    });
    expect(await grantedFor('create_issue')).toBe(false);
  });
});

describe('H2: withdrawing Always on the plugin settings sheet withdraws it', () => {
  it('removes the stored permission as well as the stored grant', async () => {
    const { db, service, grantedFor, viewOf } = build(RISKS);
    await service.setPermission(ME, 'vendor', {
      toolName: 'create_issue',
      permission: ToolPermission.ALWAYS,
      confirmDestructive: false,
    });
    expect(await grantedFor('create_issue')).toBe(true);

    await new InstallSecretsRepository(prismaDouble(db)).deleteConsent(
      db.installId,
      'create_issue',
    );

    expect(await grantedFor('create_issue')).toBe(false);
    expect(await viewOf('create_issue')).toBe(ToolPermission.ASK);
  });

  it('also removes that tool\'s "allow for this chat" grants, and only that tool\'s', async () => {
    const { db, service } = build(RISKS);
    await service.setPermission(ME, 'vendor', {
      toolName: 'create_issue',
      permission: ToolPermission.ALWAYS,
      confirmDestructive: false,
    });
    db.pluginChatConsent.rows.push(
      { userId: ME, targetKey: db.installId, toolName: 'create_issue' },
      { userId: ME, targetKey: db.installId, toolName: 'search' },
      { userId: ME, targetKey: 'another-install', toolName: 'create_issue' },
    );

    await new InstallSecretsRepository(prismaDouble(db)).deleteConsent(
      db.installId,
      'create_issue',
    );

    expect(db.pluginChatConsent.rows).toEqual([
      { userId: ME, targetKey: db.installId, toolName: 'search' },
      { userId: ME, targetKey: 'another-install', toolName: 'create_issue' },
    ]);
  });

  it('leaves a Never row and another tool alone', async () => {
    const { db, service } = build({ ...RISKS, other_write: RiskLevel.WRITE });
    await service.setPermission(ME, 'vendor', {
      toolName: 'other_write',
      permission: ToolPermission.ALWAYS,
      confirmDestructive: false,
    });
    await service.setPermission(ME, 'vendor', {
      toolName: 'create_issue',
      permission: ToolPermission.NEVER,
      confirmDestructive: false,
    });
    await new InstallSecretsRepository(prismaDouble(db)).deleteConsent(
      db.installId,
      'create_issue',
    );
    expect(db.permissionRules()).toEqual(
      expect.arrayContaining([
        { toolName: 'create_issue', risk: null, permission: 'NEVER', grantedRisk: null },
        { toolName: 'other_write', risk: null, permission: 'ALWAYS', grantedRisk: 'WRITE' },
      ]),
    );
  });
});

describe('L5: a chat grant does not outlive a stricter setting', () => {
  it('drops the chat grants of a tool the user sets to Ask or Never', async () => {
    const { db, service } = build(RISKS);
    db.pluginChatConsent.rows.push(
      { userId: ME, targetKey: db.installId, toolName: 'create_issue' },
      { userId: ME, targetKey: db.installId, toolName: 'search' },
    );
    await service.setPermission(ME, 'vendor', {
      toolName: 'create_issue',
      permission: ToolPermission.ASK,
      confirmDestructive: false,
    });
    expect(db.pluginChatConsent.rows.map((row) => row['toolName'])).toEqual(['search']);
  });

  it('keeps the chat grants when the user sets Always', async () => {
    const { db, service } = build(RISKS);
    db.pluginChatConsent.rows.push({
      userId: ME,
      targetKey: db.installId,
      toolName: 'create_issue',
    });
    await service.setPermission(ME, 'vendor', {
      toolName: 'create_issue',
      permission: ToolPermission.ALWAYS,
      confirmDestructive: false,
    });
    expect(db.pluginChatConsent.rows).toHaveLength(1);
  });
});

describe('L6: a tool-level Always is held to the risk it was given for', () => {
  it('stops counting when the tool is re-curated to a higher risk', async () => {
    const { service, grantedFor, viewOf, state } = build(RISKS);
    await service.setPermission(ME, 'vendor', {
      toolName: 'search',
      permission: ToolPermission.ALWAYS,
      confirmDestructive: false,
    });
    expect(await grantedFor('search')).toBe(true);

    state.risks = { ...RISKS, search: RiskLevel.WRITE };

    expect(await grantedFor('search')).toBe(false);
    expect(await viewOf('search')).toBe(ToolPermission.ASK);
  });
});

describe('H3 and L5: a changed tool loses its Always and its chat grants, never its Never', () => {
  it('deletes only the Always rows of a changed or missing tool', async () => {
    const db = new MemoryPermissionDb();
    db.pluginToolPermission.rows.push(
      { userId: ME, installId: db.installId, toolName: 'blocked', permission: 'NEVER' },
      { userId: ME, installId: db.installId, toolName: 'trusted', permission: 'ALWAYS' },
      { userId: ME, installId: db.installId, toolName: 'asking', permission: 'ASK' },
    );
    db.pluginToolConsent.rows.push({
      installId: db.installId,
      toolName: 'trusted',
      level: 'WRITE',
    });
    db.pluginChatConsent.rows.push(
      { userId: ME, targetKey: db.installId, toolName: 'trusted' },
      { userId: ME, targetKey: db.installId, toolName: 'untouched' },
    );
    (db.pluginInstall as { findFirst: unknown }).findFirst = vi.fn(async () => ({
      id: db.installId,
    }));

    const stored = await new InstallToolsRepository(prismaDouble(db)).replace(
      ME,
      db.installId,
      [],
      ['blocked', 'trusted', 'asking'],
    );

    expect(stored).toBe(true);
    expect(db.permissionRules().map((rule) => rule.toolName)).toEqual(['blocked', 'asking']);
    expect(db.consentRules()).toEqual([]);
    expect(db.pluginChatConsent.rows.map((row) => row['toolName'])).toEqual(['untouched']);
  });
});
