import { randomUUID } from 'node:crypto';

import { ConsentRequestState } from '../../../common/enums/consent-request-status.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import {
  type ChatGrantRow,
  type ConsentRequestRow,
  type ConsumeInput,
  type DecideInput,
  type OpenConsentInput,
} from '../../consent-requests/types/consent-request.types';
import { pendingKeyOf } from '../../consent-requests/utilities/pending-key.utility';

/**
 * The consent tables in memory, with the same conditional-update rules as the Prisma repositories
 * (one winner per decision, an approval spent once and only for the same user, call id, tool, target
 * and argument hash, a lapsed question closes). The real repositories are held to those rules by their
 * own spec against the database layer; this twin lets the real flow and service classes run end to end.
 */
export class MemoryConsentStore {
  readonly rows = new Map<string, ConsentRequestRow>();
  readonly keys = new Map<string, string>();
  readonly chatGrants: ChatGrantRow[] = [];
  /** Standing "always allow" decisions, per `${installOrServerId}:${tool}`. */
  readonly standing = new Map<string, { level: RiskLevel; confirmedDestructive: boolean }>();

  // ---- the ConsentRequestsRepository surface ----

  findOwned(userId: string, id: string): Promise<ConsentRequestRow | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row?.userId === userId ? { ...row } : null);
  }

  findByCall(userId: string, callId: string): Promise<ConsentRequestRow | null> {
    const row = [...this.rows.values()].find((r) => r.userId === userId && r.callId === callId);
    return Promise.resolve(row === undefined ? null : { ...row });
  }

  async open(input: OpenConsentInput, now: Date): Promise<ConsentRequestRow> {
    const key = pendingKeyOf(input);
    const existing = await this.findByCall(input.userId, input.callId);
    if (existing === null) return this.openByKey(key, now) ?? this.create(input, key, now);
    const lapsed =
      existing.status === ConsentRequestState.EXPIRED ||
      (existing.status === ConsentRequestState.PENDING && existing.expiresAt <= now);
    if (existing.argsHash === input.argsHash && !lapsed) return existing;
    const sibling = this.openByKey(key, now);
    if (sibling !== null && sibling.id !== existing.id) return sibling;
    const reset: ConsentRequestRow = {
      ...existing,
      argsHash: input.argsHash,
      argsPreview: input.argsPreview,
      reason: input.reason,
      status: ConsentRequestState.PENDING,
      choice: null,
      decidedAt: null,
      consumedAt: null,
      createdAt: now,
      expiresAt: input.expiresAt,
    };
    this.rows.set(existing.id, reset);
    this.keys.set(key, existing.id);
    return reset;
  }

  listPending(
    userId: string,
    now: Date,
    limit: number,
    conversationId?: string,
  ): Promise<ConsentRequestRow[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter(
          (row) =>
            row.userId === userId &&
            row.status === ConsentRequestState.PENDING &&
            row.expiresAt > now &&
            (conversationId === undefined || row.conversationId === conversationId),
        )
        .slice(0, limit),
    );
  }

  markExpired(userId: string, id: string, now: Date): Promise<void> {
    const row = this.rows.get(id);
    if (
      row?.userId === userId &&
      row.status === ConsentRequestState.PENDING &&
      row.expiresAt <= now
    ) {
      this.rows.set(id, { ...row, status: ConsentRequestState.EXPIRED });
      this.dropKey(id);
    }
    return Promise.resolve();
  }

  decide(input: DecideInput): Promise<boolean> {
    const row = this.rows.get(input.id);
    const open =
      row?.userId === input.userId &&
      row.status === ConsentRequestState.PENDING &&
      row.expiresAt > input.now;
    if (!open) return Promise.resolve(false);
    this.rows.set(input.id, {
      ...row,
      status: input.status,
      choice: input.choice,
      decidedAt: input.now,
    });
    this.dropKey(input.id);
    const effect = input.effect;
    if (effect.kind === 'CHAT_GRANT') {
      this.chatGrants.push({
        id: randomUUID(),
        userId: input.userId,
        conversationId: effect.conversationId,
        targetKey: effect.targetKey,
        pluginSlug: effect.pluginSlug,
        toolName: effect.toolName,
        riskLevel: effect.riskLevel,
        grantedAt: input.now,
        expiresAt: effect.expiresAt,
      });
    } else if (effect.kind === 'INSTALL_CONSENT') {
      this.standing.set(`${effect.installId}:${effect.toolName}`, {
        level: effect.riskLevel,
        confirmedDestructive: effect.confirmedDestructive,
      });
    } else if (effect.kind === 'SERVER_TOOL') {
      this.standing.set(`${effect.serverId}:${effect.toolName}`, {
        level: RiskLevel.WRITE,
        confirmedDestructive: false,
      });
    }
    return Promise.resolve(true);
  }

  consume(input: ConsumeInput): Promise<boolean> {
    const row = this.rows.get(input.requestId);
    const spendable =
      row?.userId === input.userId &&
      row.callId === input.callId &&
      row.argsHash === input.argsHash &&
      row.toolName === input.toolName &&
      row.installId === input.installId &&
      row.serverId === input.serverId &&
      row.status === ConsentRequestState.APPROVED &&
      row.consumedAt === null &&
      row.expiresAt > input.now;
    if (!spendable) return Promise.resolve(false);
    this.rows.set(input.requestId, {
      ...row,
      status: ConsentRequestState.CONSUMED,
      consumedAt: input.now,
    });
    return Promise.resolve(true);
  }

  // ---- the ChatConsentsRepository surface ----

  exists(input: {
    userId: string;
    conversationId: string;
    targetKey: string;
    toolName: string;
    now: Date;
  }): Promise<boolean> {
    return Promise.resolve(
      this.chatGrants.some(
        (grant) =>
          grant.userId === input.userId &&
          grant.conversationId === input.conversationId &&
          grant.targetKey === input.targetKey &&
          grant.toolName === input.toolName &&
          grant.expiresAt > input.now,
      ),
    );
  }

  listActive(userId: string, now: Date, limit: number): Promise<ChatGrantRow[]> {
    return Promise.resolve(
      this.chatGrants
        .filter((grant) => grant.userId === userId && grant.expiresAt > now)
        .slice(0, limit),
    );
  }

  revoke(userId: string, id: string): Promise<boolean> {
    const at = this.chatGrants.findIndex((grant) => grant.id === id && grant.userId === userId);
    if (at < 0) return Promise.resolve(false);
    this.chatGrants.splice(at, 1);
    return Promise.resolve(true);
  }

  /** Time passes for every open question: used to prove an unanswered card lapses. */
  ageEverything(byMs: number): void {
    for (const [id, row] of this.rows) {
      this.rows.set(id, {
        ...row,
        createdAt: new Date(row.createdAt.getTime() - byMs),
        expiresAt: new Date(row.expiresAt.getTime() - byMs),
      });
    }
  }

  private openByKey(key: string, now: Date): ConsentRequestRow | null {
    const id = this.keys.get(key);
    const row = id === undefined ? undefined : this.rows.get(id);
    if (id === undefined || row === undefined) return null;
    if (row.expiresAt > now) return row;
    if (row.status === ConsentRequestState.PENDING) {
      this.rows.set(id, { ...row, status: ConsentRequestState.EXPIRED });
    }
    this.keys.delete(key);
    return null;
  }

  private create(input: OpenConsentInput, key: string, now: Date): ConsentRequestRow {
    const row: ConsentRequestRow = {
      ...input,
      id: randomUUID(),
      status: ConsentRequestState.PENDING,
      choice: null,
      createdAt: now,
      decidedAt: null,
      consumedAt: null,
    };
    this.rows.set(row.id, row);
    this.keys.set(key, row.id);
    return row;
  }

  private dropKey(id: string): void {
    for (const [key, value] of this.keys) if (value === id) this.keys.delete(key);
  }
}
