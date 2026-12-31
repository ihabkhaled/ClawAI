import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConsentChoiceKind } from '../../../../common/enums/consent-choice.enum';
import { ConsentRequestState } from '../../../../common/enums/consent-request-status.enum';
import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import {
  catalogRow,
  installRow,
  serverRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  type ConsentRequestRow,
  type DecisionEffect,
  type OpenConsentInput,
} from '../../types/consent-request.types';
import { ChatConsentsRepository } from '../chat-consents.repository';
import { ConsentRequestsRepository } from '../consent-requests.repository';

const NOW = new Date('2026-05-01T00:00:00.000Z');
const LATER = new Date('2026-05-01T01:00:00.000Z');
const AFTER = new Date('2026-05-01T02:00:00.000Z');

describe.skipIf(!specDatabaseUrl)('consent repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let requests: ConsentRequestsRepository;
  let grants: ChatConsentsRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    requests = new ConsentRequestsRepository(prisma);
    grants = new ChatConsentsRepository(prisma);
  });

  afterAll(async () => close());

  const input = (overrides: Partial<OpenConsentInput> = {}): OpenConsentInput => ({
    userId: uid('user'),
    installId: null,
    serverId: null,
    pluginSlug: 'github',
    pluginName: 'GitHub',
    toolName: 'create_issue',
    toolTitle: 'Create issue',
    riskLevel: RiskLevel.WRITE,
    callId: uid('call'),
    conversationId: uid('chat'),
    messageId: null,
    surface: 'chat',
    argsHash: 'a1',
    argsPreview: 'preview',
    reason: 'because',
    expiresAt: LATER,
    ...overrides,
  });

  const approve = (row: ConsentRequestRow, effect: DecisionEffect): Promise<boolean> =>
    requests.decide({
      id: row.id,
      userId: row.userId,
      now: NOW,
      status: ConsentRequestState.APPROVED,
      choice: ConsentChoiceKind.ALLOW_ONCE,
      effect,
    });

  it('keeps one open card per ask, and resets it when arguments change or it lapsed', async () => {
    const ask = input();
    const first = await requests.open(ask, NOW);

    expect((await requests.open(ask, NOW)).id).toBe(first.id);
    expect((await requests.open({ ...ask, callId: uid('call') }, NOW)).id).toBe(first.id);
    const changed = await requests.open({ ...ask, argsHash: 'a2', argsPreview: 'new' }, NOW);
    expect(changed).toMatchObject({ id: first.id, argsHash: 'a2', argsPreview: 'new' });
    const revived = await requests.open(
      { ...ask, argsHash: 'a2', expiresAt: new Date('2027-01-01') },
      AFTER,
    );
    expect(revived).toMatchObject({ id: first.id, status: ConsentRequestState.PENDING });
    expect(revived.createdAt).toEqual(AFTER);
    expect((await requests.findByCall(ask.userId, ask.callId))?.id).toBe(first.id);
    expect(await requests.findOwned(uid('user'), first.id)).toBeNull();
  });

  it('frees the key of a lapsed card and gives a repeated call the open sibling', async () => {
    const ask = input();
    const old = await requests.open(ask, NOW);
    const fresh = await requests.open(
      { ...ask, callId: uid('call'), expiresAt: new Date('2027-01-01') },
      AFTER,
    );

    expect(fresh.id).not.toBe(old.id);
    expect((await requests.findOwned(ask.userId, old.id))?.status).toBe(
      ConsentRequestState.EXPIRED,
    );
    expect((await requests.open(ask, AFTER)).id).toBe(fresh.id);
  });

  it('is decided once and spent once, by the exact call only', async () => {
    const row = await requests.open(input(), NOW);
    const consume = {
      userId: row.userId,
      requestId: row.id,
      callId: row.callId,
      argsHash: row.argsHash,
      toolName: row.toolName,
      installId: null,
      serverId: null,
      now: NOW,
    };

    expect(await requests.consume(consume)).toBe(false);
    expect(await approve(row, { kind: 'NONE' })).toBe(true);
    expect(await approve(row, { kind: 'NONE' })).toBe(false);
    expect(await requests.consume({ ...consume, argsHash: 'other' })).toBe(false);
    expect(await requests.consume(consume)).toBe(true);
    expect(await requests.consume(consume)).toBe(false);
    expect(await requests.findOwned(row.userId, row.id)).toMatchObject({
      status: ConsentRequestState.CONSUMED,
      consumedAt: NOW,
    });
  });

  it('writes the chat grant with the decision, renews it, lists and revokes it', async () => {
    const row = await requests.open(input(), NOW);
    const grant = {
      kind: 'CHAT_GRANT' as const,
      conversationId: row.conversationId ?? '',
      targetKey: 'target',
      pluginSlug: 'github',
      toolName: row.toolName,
      riskLevel: RiskLevel.WRITE,
      expiresAt: LATER,
    };
    await approve(row, grant);
    const again = await requests.open(input({ userId: row.userId }), NOW);
    await approve(again, { ...grant, expiresAt: AFTER });

    const key = {
      userId: row.userId,
      conversationId: grant.conversationId,
      targetKey: 'target',
      toolName: grant.toolName,
    };
    expect(await grants.exists({ ...key, now: NOW })).toBe(true);
    expect(await grants.exists({ ...key, now: AFTER })).toBe(false);
    const active = await grants.listActive(row.userId, NOW, 10);
    expect(active).toMatchObject([{ expiresAt: AFTER, riskLevel: RiskLevel.WRITE }]);
    expect(await grants.revoke(uid('user'), active[0]?.id ?? '')).toBe(false);
    expect(await grants.revoke(row.userId, active[0]?.id ?? '')).toBe(true);
  });

  it('writes the standing consent for an install, updating it on a second yes', async () => {
    const userId = uid('user');
    const installId = await installRow(prisma, userId, await catalogRow(prisma));
    const effect = (confirmedDestructive: boolean): DecisionEffect => ({
      kind: 'INSTALL_CONSENT',
      installId,
      toolName: 'create_issue',
      riskLevel: RiskLevel.DESTRUCTIVE,
      confirmedDestructive,
    });

    await approve(await requests.open(input({ userId, installId }), NOW), effect(false));
    await approve(await requests.open(input({ userId, installId }), NOW), effect(true));

    expect(await prisma.orm.public.PluginToolConsent.where({ installId }).all()).toMatchObject([
      { level: 'DESTRUCTIVE', confirmedDestructive: true },
    ]);
  });

  it('marks a server tool only on the owner server', async () => {
    const userId = uid('user');
    const { id: serverId } = await serverRow(prisma, userId);
    await prisma.orm.public.McpServerTool.create({
      serverId,
      name: 'run',
      localName: 'run',
      description: 'd',
      inputSchema: {},
      schemaHash: 'h',
    });
    const granted = async (): Promise<boolean | undefined> =>
      (await prisma.orm.public.McpServerTool.where({ serverId }).first())?.consentGranted;
    const effect = { kind: 'SERVER_TOOL' as const, serverId, toolName: 'run' };

    await approve(await requests.open(input(), NOW), { ...effect, userId: uid('user') });
    expect(await granted()).toBe(false);
    await approve(await requests.open(input({ userId }), NOW), { ...effect, userId });
    expect(await granted()).toBe(true);
  });

  it('lists open cards, expires lapsed ones and blanks only settled previews', async () => {
    const userId = uid('user');
    const open = await requests.open(input({ userId }), NOW);
    const other = await requests.open(input({ userId, toolName: 'other' }), NOW);

    expect((await requests.listPending(userId, NOW, 10)).map((row) => row.id)).toEqual(
      expect.arrayContaining([open.id, other.id]),
    );
    expect(
      (await requests.listPending(userId, NOW, 10, open.conversationId ?? '')).map((r) => r.id),
    ).toEqual([open.id]);

    await requests.blankPreview(userId, open.id, NOW);
    expect((await requests.findOwned(userId, open.id))?.argsPreview).toBe('preview');
    await requests.markExpired(userId, open.id, AFTER);
    await requests.blankPreview(userId, open.id, AFTER);
    expect(await requests.findOwned(userId, open.id)).toMatchObject({
      status: ConsentRequestState.EXPIRED,
      argsPreview: '',
      pendingKey: null,
    });
  });
});
