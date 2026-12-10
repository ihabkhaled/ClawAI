import { Injectable, Logger } from '@nestjs/common';

import { PluginEventPattern } from '../../../common/enums/plugin-event-pattern.enum';
import { PluginEventsManager } from '../../events/managers/plugin-events.manager';
import { InvocationAuditRepository } from '../repositories/invocation-audit.repository';
import { type AuditEntry } from '../types/invoke.types';
import { toInvocationState } from '../utilities/to-invocation-state.utility';

/**
 * Records what happened to a call, without payloads: who, which tool, how it ended, a hash of the
 * arguments, byte counts and timing. A failure to write is logged and swallowed, because the
 * user already has their answer; the unique (userId, callId) key stops a replay from doubling it.
 * Each new row is also announced as `plugin.invoked`.
 */
@Injectable()
export class InvocationAuditManager {
  private readonly logger = new Logger(InvocationAuditManager.name);

  constructor(
    private readonly repository: InvocationAuditRepository,
    private readonly events: PluginEventsManager,
  ) {}

  async record(entry: AuditEntry): Promise<void> {
    try {
      const inserted = await this.repository.insert({
        userId: entry.userId,
        installId: entry.target.installId,
        pluginId: entry.target.pluginId,
        serverId: entry.target.serverId,
        callId: entry.callId,
        toolName: entry.target.toolName,
        conversationId: entry.conversationId ?? null,
        messageId: entry.messageId ?? null,
        surface: entry.surface,
        status: toInvocationState(entry.status),
        riskLevel: entry.target.riskLevel,
        consentDecision: entry.consentDecision,
        taintedTurn: entry.tainted,
        argsHash: entry.argsHash,
        resultBytes: entry.resultBytes,
        truncated: entry.truncated,
        errorCode: entry.errorCode,
        durationMs: entry.durationMs,
      });
      if (inserted) await this.announce(entry);
    } catch {
      this.logger.error(`record: could not write the audit row for call ${entry.callId}`);
    }
  }

  private announce(entry: AuditEntry): Promise<void> {
    return this.events.publish(PluginEventPattern.INVOKED, {
      userId: entry.userId,
      callId: entry.callId,
      installId: entry.target.installId,
      serverId: entry.target.serverId,
      pluginSlug: entry.target.slug,
      toolName: entry.target.toolName,
      surface: entry.surface,
      status: toInvocationState(entry.status),
      riskLevel: entry.target.riskLevel,
      consentDecision: entry.consentDecision,
      tainted: entry.tainted,
      errorCode: entry.errorCode,
      durationMs: entry.durationMs,
    });
  }

  async alreadyRecorded(userId: string, callId: string): Promise<boolean> {
    return this.repository.existsForCall(userId, callId);
  }
}
