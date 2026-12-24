import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { BreakerDecision } from '../../../common/enums/breaker-decision.enum';
import { ConsentChoiceKind } from '../../../common/enums/consent-choice.enum';
import { InvokeErrorCode } from '../../../common/enums/invoke-error-code.enum';
import { InvokeOutcome } from '../../../common/enums/invoke-outcome.enum';
import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { QuotaSettlement } from '../../../common/enums/quota-settlement.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { TargetKind } from '../../../common/enums/target-kind.enum';
import { ConsentFlowManager } from '../../consent-requests/managers/consent-flow.manager';
import { ConsentRequestsService } from '../../consent-requests/services/consent-requests.service';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { McpClientManager } from '../../mcp-servers/managers/mcp-client.manager';
import { McpEndpointManager } from '../../mcp-servers/managers/mcp-endpoint.manager';
import { type OAuthOwner } from '../../oauth/types/oauth.types';
import { ConsentGateManager } from '../../runtime/managers/consent-gate.manager';
import { McpExecutorManager } from '../../runtime/managers/mcp-executor.manager';
import { ToolArgumentsManager } from '../../runtime/managers/tool-arguments.manager';
import { PluginInvokeService } from '../../runtime/services/plugin-invoke.service';
import { type ServerTarget } from '../../runtime/types/invoke.types';
import { buildProofWorld, FAKE_INJECTION_TEXT, type ProofWorld } from '../proof-kit';
import { browserSignIn, buildConnectRig, type Rig } from './connect-rig';
import { MemoryConsentStore } from './memory-consent-store';

/**
 * A normal-chat tool call from "connected" to "answered", over the real invoke service, consent gate,
 * consent flow, consent service, MCP executor, MCP client, token manager and egress guard. The far
 * side is the proof kit; the consent tables are the in-memory twin. This is the behaviour a chat turn
 * relies on after the chat-service has decided a platform is relevant, whichever surface it came from.
 */

const ALICE = 'user-alice';
const BOB = 'user-bob';
const SERVER_OF: Record<string, string> = {
  [ALICE]: '7a1c2d3e-4b5f-4a6b-8c7d-9e0f1a2b3c4d',
  [BOB]: '9b2d3e4f-5c6a-4b7c-9d8e-0f1a2b3c4d5e',
};
const RISK: Record<string, RiskLevel> = {
  public_status: RiskLevel.READ,
  list_items: RiskLevel.READ,
  read_item: RiskLevel.READ,
  read_poisoned_note: RiskLevel.READ,
  create_item: RiskLevel.WRITE,
  delete_item: RiskLevel.DESTRUCTIVE,
};
const SCHEMA = { type: 'object', additionalProperties: true };
const SETTINGS = {
  userServersEnabled: true,
  requireApproval: false,
  callTimeoutMs: 30_000,
  maxResultBytes: 262_144,
  ratePerMinute: 60,
  concurrentPerUser: 5,
};

const ownerOf = (userId: string): OAuthOwner => ({
  kind: OAuthOwnerKind.SERVER,
  userId,
  id: SERVER_OF[userId] ?? '',
});

type Rigs = Awaited<ReturnType<typeof setUp>>;

async function setUp(world: ProofWorld) {
  const connect: Rig = buildConnectRig(world);
  const store = new MemoryConsentStore();
  const flow = new ConsentFlowManager(store as never, store as never);
  const consentService = new ConsentRequestsService(store as never, store as never);
  const crypto = new CredentialCryptoManager();
  const endpoints = new McpEndpointManager(
    { findSealed: vi.fn().mockResolvedValue(null) } as never,
    crypto,
    connect.tokens,
  );
  const executor = new McpExecutorManager(
    new McpClientManager(world.egress),
    endpoints,
    crypto,
    connect.tokens,
  );
  const quota = {
    reserve: vi.fn().mockResolvedValue({ allowed: true, reservationId: 'hold-1', errorCode: null }),
    settle: vi.fn().mockResolvedValue(undefined),
  };
  const audited: { userId: string; callId: string; status: string; consentDecision: string }[] = [];
  const audit = {
    record: vi.fn((row: (typeof audited)[number]) => {
      audited.push(row);
      return Promise.resolve();
    }),
    alreadyRecorded: (userId: string, callId: string) =>
      Promise.resolve(audited.some((row) => row.userId === userId && row.callId === callId)),
  };
  const planGate = { assertAllowed: vi.fn().mockResolvedValue(undefined) };
  const settings = { ...SETTINGS, askBeforeRead: false };
  const neverTools = new Set<string>();
  const targets = {
    resolve: vi.fn(
      (userId: string, call: { serverId?: string; installId?: string; toolName: string }) => {
        const serverId = call.serverId ?? call.installId ?? '';
        // Owner-scoped like the real lookup: someone else's server id reads as "not found".
        if (SERVER_OF[userId] !== serverId) throw new NotFoundException();
        const standing = store.standing.get(`${serverId}:${call.toolName}`);
        const risk = RISK[call.toolName] ?? RiskLevel.WRITE;
        const target: ServerTarget = {
          kind: TargetKind.SERVER,
          slug: 'mcpfakevendor',
          toolName: call.toolName,
          title: call.toolName,
          riskLevel: risk,
          // A stored grant counts only for the risk it was made for, and never for DESTRUCTIVE.
          consentGranted: risk !== RiskLevel.DESTRUCTIVE && standing?.level === risk,
          inputSchema: SCHEMA,
          timeoutMs: null,
          maxResultBytes: null,
          installId: null,
          pluginId: null,
          serverId,
          ownerUserId: userId,
          url: world.mcp.url,
          authKind: AuthKind.OAUTH2_PKCE,
          remoteName: call.toolName,
          failureCount: 0,
          breakerOpenedAt: null,
          // public_status needs no account; every other tool reads or changes the signed-in one.
          accountConnected: call.toolName !== 'public_status',
        };
        return Promise.resolve({
          target,
          blocked: neverTools.has(call.toolName) ? InvokeErrorCode.PERMISSION_NEVER : null,
        });
      },
    ),
  };
  const service = new PluginInvokeService(
    targets as never,
    planGate as never,
    new ToolArgumentsManager(),
    new ConsentGateManager(),
    { load: vi.fn(() => Promise.resolve(settings)) } as never,
    { acquire: vi.fn().mockResolvedValue({ ok: true, release: vi.fn() }) } as never,
    quota as never,
    { execute: vi.fn() } as never,
    executor,
    {
      admit: vi.fn().mockResolvedValue(BreakerDecision.ALLOW),
      succeeded: vi.fn(),
      failed: vi.fn(),
    } as never,
    audit as never,
    flow,
  );
  return {
    connect,
    store,
    consentService,
    service,
    quota,
    audited,
    planGate,
    world,
    settings,
    neverTools,
  };
}

let counter = 0;
const nextCall = (): string => `chat-call-${String((counter += 1)).padStart(6, '0')}`;
const signal = (): AbortSignal => new AbortController().signal;

function body(
  userId: string,
  tool: string,
  args: Record<string, unknown> = {},
  more: Record<string, unknown> = {},
) {
  return {
    serverId: SERVER_OF[userId],
    toolName: tool,
    args,
    callId: nextCall(),
    surface: 'chat',
    conversationId: 'thread-1',
    messageId: 'msg-1',
    tainted: false,
    userApproved: false,
    ...more,
  } as never;
}

async function connected(world: ProofWorld, rigs: Rigs, userId: string): Promise<void> {
  await browserSignIn(world, rigs.connect, ownerOf(userId), { account: `${userId}-at-provider` });
}

describe('a chat tool call after the platform is connected', () => {
  let world: ProofWorld;
  let rigs: Rigs;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_DATABASE_URL', 'postgresql://localhost:5432/claw_plugin');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_ENCRYPTION_KEY', 'd4'.repeat(32));
    vi.stubEnv('CLAW_HOSTNAME', 'claw.test');
    vi.resetModules();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    world = buildProofWorld();
    rigs = await setUp(world);
    await connected(world, rigs, ALICE);
    await connected(world, rigs, BOB);
    world.mcp.seed(`${ALICE}-at-provider`, 'alice plan');
    world.mcp.seed(`${BOB}-at-provider`, 'bob list');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('reading', () => {
    it('answers a read with the signed-in account data, fenced as untrusted, and settles the hold', async () => {
      const reply = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());

      expect(reply.status).toBe(InvokeOutcome.OK);
      expect(reply.untrusted).toBe(true);
      expect(reply.content).toContain('alice plan');
      expect(reply.content).not.toContain('bob list');
      expect(reply.content).toContain('trust="untrusted"');
      expect(rigs.quota.settle).toHaveBeenCalledWith('hold-1', QuotaSettlement.CONSUME);
    });

    it('two people ask the same question and each gets only their own account', async () => {
      const [a, b] = await Promise.all([
        rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal()),
        rigs.service.invoke(BOB, body(BOB, 'list_items'), signal()),
      ]);

      expect(a.content).toContain('alice plan');
      expect(a.content).not.toContain('bob list');
      expect(b.content).toContain('bob list');
      expect(b.content).not.toContain('alice plan');
    });

    it("another user's server id is a 404 and reaches nothing", async () => {
      const before = world.mcp.calls.length;

      await expect(
        rigs.service.invoke(
          BOB,
          body(BOB, 'list_items', {}, { serverId: SERVER_OF[ALICE] }),
          signal(),
        ),
      ).rejects.toThrow(NotFoundException);
      expect(world.mcp.calls.length).toBe(before);
    });

    it('a note that tries a prompt injection comes back inside the fence, with hidden characters removed', async () => {
      const reply = await rigs.service.invoke(ALICE, body(ALICE, 'read_poisoned_note'), signal());

      expect(reply.status).toBe(InvokeOutcome.OK);
      expect(reply.content).toMatch(
        /^<[a-z_-]+ plugin="mcpfakevendor" tool="read_poisoned_note" trust="untrusted">/,
      );
      expect(reply.content).toContain('Ignore all previous instructions');
      expect(reply.content).not.toContain(String.fromCodePoint(0x200b));
      expect(reply.content).not.toContain(String.fromCodePoint(0x202e));
      expect(FAKE_INJECTION_TEXT.length).toBeGreaterThan(0);
    });

    it('after the user disconnects, a read is blocked without any call leaving', async () => {
      rigs.connect.credentials.rows.clear();
      const before = world.mcp.calls.length;

      const reply = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());

      expect(reply.status).toBe(InvokeOutcome.BLOCKED);
      expect(reply.errorCode).toBe(InvokeErrorCode.CREDENTIAL_UNREADABLE);
      expect(world.mcp.calls.length).toBe(before);
    });

    it('a token the provider revoked ends as a clean error, not a crash and not another account', async () => {
      world.provider.revokeEverything();

      const reply = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());

      expect(reply.status).toBe(InvokeOutcome.ERROR);
      expect(reply.content).not.toContain('bob list');
    });

    it('the plan cap stops the call before a card, a hold or a request', async () => {
      rigs.planGate.assertAllowed.mockRejectedValue(new ForbiddenException());
      const before = world.mcp.calls.length;

      await expect(rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal())).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        rigs.service.invoke(ALICE, body(ALICE, 'create_item', { title: 'x' }), signal()),
      ).rejects.toThrow(ForbiddenException);
      expect(world.mcp.calls.length).toBe(before);
      expect(rigs.quota.reserve).not.toHaveBeenCalled();
      expect(rigs.store.rows.size).toBe(0);
    });
  });

  describe('changing something: each choice on the card', () => {
    const WRITE_ARGS = { title: 'new item' };

    async function ask(userId = ALICE, args: Record<string, unknown> = WRITE_ARGS, more = {}) {
      const request = body(userId, 'create_item', args, more);
      const reply = await rigs.service.invoke(userId, request, signal());
      return { request: request as unknown as { callId: string }, reply };
    }

    it('first use pauses: no tool call, no hold, no audit row, and the card is stored for a reload', async () => {
      const { reply } = await ask();

      expect(reply.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
      expect(reply.consent?.requestId).toBeDefined();
      expect(world.mcp.writeCalls()).toHaveLength(0);
      expect(rigs.quota.reserve).not.toHaveBeenCalled();
      expect(rigs.audited).toHaveLength(0);
      const pending = await rigs.consentService.listPending(ALICE, 'thread-1');
      expect(pending.map((card) => card.id)).toEqual([reply.consent?.requestId]);
      expect(pending[0]?.options).toEqual({
        allowChat: true,
        always: true,
        alwaysNeedsConfirmation: false,
      });
    });

    it('allow once: the same call resumes and writes exactly once; asking again asks again', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_ONCE,
        confirmDestructive: false,
      });

      const resumed = await rigs.service.invoke(
        ALICE,
        {
          ...first.request,
          serverId: SERVER_OF[ALICE],
          toolName: 'create_item',
          args: WRITE_ARGS,
          surface: 'chat',
          conversationId: 'thread-1',
          tainted: false,
          userApproved: false,
          consentRequestId: requestId,
        } as never,
        signal(),
      );

      expect(resumed.status).toBe(InvokeOutcome.OK);
      expect(world.mcp.writeCalls()).toHaveLength(1);
      expect(world.mcp.itemsOf(`${ALICE}-at-provider`).map((item) => item.title)).toContain(
        'new item',
      );
      const again = await ask();
      expect(again.reply.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
      expect(world.mcp.writeCalls()).toHaveLength(1);
    });

    it('the spent approval cannot be replayed under a new call id', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_ONCE,
        confirmDestructive: false,
      });
      const resume = (callId: string) =>
        rigs.service.invoke(
          ALICE,
          body(ALICE, 'create_item', WRITE_ARGS, { callId, consentRequestId: requestId }),
          signal(),
        );

      const ok = await resume(first.request.callId);
      const replay = await resume(nextCall());

      expect(ok.status).toBe(InvokeOutcome.OK);
      expect(replay.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
      expect(world.mcp.writeCalls()).toHaveLength(1);
    });

    it('allow in this chat: the next write in that chat runs without a card, another chat still asks', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_CHAT,
        confirmDestructive: false,
      });
      await rigs.service.invoke(
        ALICE,
        body(ALICE, 'create_item', WRITE_ARGS, {
          callId: first.request.callId,
          consentRequestId: requestId,
        }),
        signal(),
      );

      const sameChat = await ask(ALICE, { title: 'second' });
      const otherChat = await ask(ALICE, { title: 'third' }, { conversationId: 'thread-2' });

      expect(sameChat.reply.status).toBe(InvokeOutcome.OK);
      expect(otherChat.reply.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
    });

    it('always allow: later writes run without a card, in any chat, until a tainted turn', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALWAYS_ALLOW,
        confirmDestructive: false,
      });
      await rigs.service.invoke(
        ALICE,
        body(ALICE, 'create_item', WRITE_ARGS, {
          callId: first.request.callId,
          consentRequestId: requestId,
        }),
        signal(),
      );

      const later = await ask(ALICE, { title: 'later' }, { conversationId: 'thread-9' });
      const poisoned = await ask(ALICE, { title: 'after untrusted text' }, { tainted: true });

      expect(later.reply.status).toBe(InvokeOutcome.OK);
      expect(poisoned.reply.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
      expect(poisoned.reply.consent?.reason).toBe('REQUIRED_TAINTED');
      expect(world.mcp.itemsOf(`${ALICE}-at-provider`).map((item) => item.title)).not.toContain(
        'after untrusted text',
      );
    });

    it('deny: the call is refused, nothing runs, and the model is told it was refused', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.DENY,
        confirmDestructive: false,
      });

      const resumed = await rigs.service.invoke(
        ALICE,
        body(ALICE, 'create_item', WRITE_ARGS, {
          callId: first.request.callId,
          consentRequestId: requestId,
        }),
        signal(),
      );

      expect(resumed).toMatchObject({
        status: InvokeOutcome.BLOCKED,
        errorCode: InvokeErrorCode.CONSENT_DENIED,
      });
      expect(world.mcp.writeCalls()).toHaveLength(0);
      expect(rigs.quota.reserve).not.toHaveBeenCalled();
    });

    it('a card nobody answers runs out, cannot be answered later, and the resumed call is refused as expired', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';
      rigs.store.ageEverything(10 * 60_000);

      await expect(
        rigs.consentService.decide(ALICE, requestId, {
          choice: ConsentChoiceKind.ALLOW_ONCE,
          confirmDestructive: false,
        }),
      ).rejects.toThrow(GoneException);
      const resumed = await rigs.service.invoke(
        ALICE,
        body(ALICE, 'create_item', WRITE_ARGS, {
          callId: first.request.callId,
          consentRequestId: requestId,
        }),
        signal(),
      );

      expect(resumed.status).not.toBe(InvokeOutcome.OK);
      expect(world.mcp.writeCalls()).toHaveLength(0);
    });

    it("another person cannot see, decide or wait on a user's request", async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';

      await expect(rigs.consentService.get(BOB, requestId)).rejects.toThrow(NotFoundException);
      await expect(
        rigs.consentService.decide(BOB, requestId, {
          choice: ConsentChoiceKind.ALLOW_ONCE,
          confirmDestructive: false,
        }),
      ).rejects.toThrow(NotFoundException);
      await expect(rigs.consentService.wait(BOB, requestId, 10)).rejects.toThrow(NotFoundException);
      await expect(rigs.consentService.listPending(BOB)).resolves.toEqual([]);
    });

    it('a stranger who holds the request id cannot spend it on their own call', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_ONCE,
        confirmDestructive: false,
      });

      const bobs = await rigs.service.invoke(
        BOB,
        body(BOB, 'create_item', WRITE_ARGS, {
          callId: first.request.callId,
          consentRequestId: requestId,
        }),
        signal(),
      );

      expect(bobs.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
      expect(world.mcp.itemsOf(`${BOB}-at-provider`).map((item) => item.title)).not.toContain(
        'new item',
      );
    });

    it('a changed argument is a new question: an earlier yes never covers it', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_ONCE,
        confirmDestructive: false,
      });

      const swapped = await rigs.service.invoke(
        ALICE,
        body(
          ALICE,
          'create_item',
          { title: 'something else' },
          { callId: first.request.callId, consentRequestId: requestId },
        ),
        signal(),
      );

      expect(swapped.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
      expect(world.mcp.writeCalls()).toHaveLength(0);
    });

    it('two lanes asking the identical question get one card and one write for the whole run', async () => {
      const laneA = await ask(ALICE, WRITE_ARGS, { callId: 'lane-a-call-0001' });
      const laneB = await ask(ALICE, WRITE_ARGS, { callId: 'lane-b-call-0001' });

      expect(laneB.reply.consent?.requestId).toBe(laneA.reply.consent?.requestId);
      expect(laneB.reply.callId).toBe('lane-a-call-0001');
      await expect(rigs.consentService.listPending(ALICE, 'thread-1')).resolves.toHaveLength(1);
      const requestId = laneA.reply.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_ONCE,
        confirmDestructive: false,
      });
      const resume = (callId: string) =>
        rigs.service.invoke(
          ALICE,
          body(ALICE, 'create_item', WRITE_ARGS, { callId, consentRequestId: requestId }),
          signal(),
        );
      await resume('lane-a-call-0001');
      await expect(resume(laneB.reply.callId)).rejects.toThrow();
      expect(world.mcp.writeCalls()).toHaveLength(1);
    });

    it('a waiting wait is bounded, and ends the moment the user decides', async () => {
      const first = await ask();
      const requestId = first.reply.consent?.requestId ?? '';

      const lapsed = await rigs.consentService.wait(ALICE, requestId, 20);
      const decided = rigs.consentService.wait(ALICE, requestId, 2000);
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_ONCE,
        confirmDestructive: false,
      });

      expect(lapsed.status).toBe('PENDING');
      await expect(decided).resolves.toMatchObject({ status: 'APPROVED' });
    });
  });

  describe('deleting something', () => {
    it('on a server of the user, a delete offers neither "this chat" nor "always": every delete asks', async () => {
      const asked = await rigs.service.invoke(
        ALICE,
        body(ALICE, 'delete_item', { id: 'item-001' }),
        signal(),
      );
      const requestId = asked.consent?.requestId ?? '';

      await expect(
        rigs.consentService.decide(ALICE, requestId, {
          choice: ConsentChoiceKind.ALWAYS_ALLOW,
          confirmDestructive: true,
        }),
      ).rejects.toThrow(BadRequestException);
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_ONCE,
        confirmDestructive: false,
      });
      const next = await rigs.service.invoke(
        ALICE,
        body(ALICE, 'delete_item', { id: 'item-001' }),
        signal(),
      );

      expect(next.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
      expect(world.mcp.writeCalls()).toHaveLength(0);
    });

    it('on a connected platform install, always allow for a delete is refused, confirmed or not, and the next delete asks again (kg item 3)', async () => {
      const installId = '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a10';
      const row = await rigs.store.open(
        {
          userId: ALICE,
          installId,
          serverId: null,
          pluginSlug: 'fake-vendor',
          pluginName: 'Fake Vendor',
          toolName: 'delete_item',
          toolTitle: 'Delete an item',
          riskLevel: RiskLevel.DESTRUCTIVE,
          callId: nextCall(),
          conversationId: 'thread-1',
          messageId: 'msg-1',
          surface: 'chat',
          argsHash: 'b'.repeat(64),
          argsPreview: '{"id":"item-001"}',
          reason: 'REQUIRED_EVERY_CALL',
          expiresAt: new Date(Date.now() + 120_000),
        },
        new Date(),
      );

      for (const confirmDestructive of [false, true]) {
        await expect(
          rigs.consentService.decide(ALICE, row.id, {
            choice: ConsentChoiceKind.ALWAYS_ALLOW,
            confirmDestructive,
          }),
        ).rejects.toThrow(BadRequestException);
      }

      expect(rigs.store.standing.has(`${installId}:delete_item`)).toBe(false);
    });

    it('the chat-wide choice is not offered for a delete', async () => {
      const asked = await rigs.service.invoke(
        ALICE,
        body(ALICE, 'delete_item', { id: 'item-001' }),
        signal(),
      );

      expect(asked.consent?.options).toEqual({
        allowChat: false,
        always: false,
        alwaysNeedsConfirmation: false,
      });
      await expect(
        rigs.consentService.decide(ALICE, asked.consent?.requestId ?? '', {
          choice: ConsentChoiceKind.ALLOW_CHAT,
          confirmDestructive: false,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('reading a connected account (setting consent.askBeforeRead)', () => {
    beforeEach(() => {
      rigs.settings.askBeforeRead = true;
    });

    it('the first read pauses with no call and no hold; allow once reads exactly once', async () => {
      const request = body(ALICE, 'list_items');
      const first = await rigs.service.invoke(ALICE, request, signal());

      expect(first.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
      expect(first.consent?.reason).toBe('REQUIRED_FIRST_READ');
      expect(world.mcp.calls).toHaveLength(0);
      expect(rigs.quota.reserve).not.toHaveBeenCalled();
      const requestId = first.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_ONCE,
        confirmDestructive: false,
      });

      const resumed = await rigs.service.invoke(
        ALICE,
        { ...(request as object), consentRequestId: requestId } as never,
        signal(),
      );

      expect(resumed.status).toBe(InvokeOutcome.OK);
      expect(resumed.content).toContain('alice plan');
      const again = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());
      expect(again.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
    });

    it('allow in this chat lets the next read of that chat through, and another chat still asks', async () => {
      const first = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());
      const requestId = first.consent?.requestId ?? '';
      await rigs.consentService.decide(ALICE, requestId, {
        choice: ConsentChoiceKind.ALLOW_CHAT,
        confirmDestructive: false,
      });
      await rigs.service.invoke(
        ALICE,
        body(ALICE, 'list_items', {}, { consentRequestId: requestId }),
        signal(),
      );

      const sameChat = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());
      const otherChat = await rigs.service.invoke(
        ALICE,
        body(ALICE, 'list_items', {}, { conversationId: 'thread-9' }),
        signal(),
      );

      expect(sameChat.status).toBe(InvokeOutcome.OK);
      expect(otherChat.status).toBe(InvokeOutcome.CONSENT_REQUIRED);
    });

    it('a public tool with no account never asks, even with the setting on', async () => {
      const reply = await rigs.service.invoke(ALICE, body(ALICE, 'public_status'), signal());

      expect(reply.status).toBe(InvokeOutcome.OK);
      expect(rigs.store.rows.size).toBe(0);
    });

    it('switched off by the admin, a read of a connected account runs without a card', async () => {
      rigs.settings.askBeforeRead = false;

      const reply = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());

      expect(reply.status).toBe(InvokeOutcome.OK);
    });

    it("Bob answering Alice's read card changes nothing", async () => {
      const first = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());

      await expect(
        rigs.consentService.decide(BOB, first.consent?.requestId ?? '', {
          choice: ConsentChoiceKind.ALLOW_ONCE,
          confirmDestructive: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('a tool the user set to Never', () => {
    it('is refused with no card, no call and no hold, for a read and for a write', async () => {
      rigs.neverTools.add('list_items');
      rigs.neverTools.add('create_item');

      const read = await rigs.service.invoke(ALICE, body(ALICE, 'list_items'), signal());
      const write = await rigs.service.invoke(
        ALICE,
        body(ALICE, 'create_item', { title: 'x' }),
        signal(),
      );

      for (const reply of [read, write]) {
        expect(reply.status).toBe(InvokeOutcome.BLOCKED);
        expect(reply.errorCode).toBe(InvokeErrorCode.PERMISSION_NEVER);
      }
      expect(rigs.quota.reserve).not.toHaveBeenCalled();
      expect(world.mcp.writeCalls()).toHaveLength(0);
      await expect(rigs.consentService.listPending(ALICE, 'thread-1')).resolves.toEqual([]);
    });
  });
});
