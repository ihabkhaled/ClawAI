import { ConsentRequestState } from '../../../common/enums/consent-request-status.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import {
  type ChatGrantRow,
  type ChatGrantView,
  type ConsentOptions,
  type ConsentRequestRow,
  type ConsentRequestView,
} from '../types/consent-request.types';

/** A PENDING row past its deadline reads EXPIRED, whether or not a sweep has written that yet. */
export function effectiveState(row: ConsentRequestRow, now: Date): ConsentRequestState {
  return row.status === ConsentRequestState.PENDING && row.expiresAt <= now
    ? ConsentRequestState.EXPIRED
    : row.status;
}

/**
 * Which buttons the card may offer. "Allow for this chat" needs a conversation and a READ or WRITE tool.
 * "Always allow" is for a catalog install's READ or WRITE tool or a WRITE tool of the user's own server. A DESTRUCTIVE tool
 * is never allowed ahead of time: deleting asks every time, so neither button is offered and
 * `alwaysNeedsConfirmation` (kept on the wire for older clients) is always false.
 */
export function optionsFor(row: ConsentRequestRow): ConsentOptions {
  const write = row.riskLevel === RiskLevel.WRITE;
  const destructive = row.riskLevel === RiskLevel.DESTRUCTIVE;
  const askable = write || row.riskLevel === RiskLevel.READ;
  return {
    allowChat: askable && row.conversationId !== null,
    always: row.installId !== null ? !destructive : write,
    alwaysNeedsConfirmation: false,
  };
}

export function toConsentView(row: ConsentRequestRow, now: Date): ConsentRequestView {
  return {
    id: row.id,
    pluginSlug: row.pluginSlug,
    pluginName: row.pluginName,
    toolName: row.toolName,
    toolTitle: row.toolTitle,
    riskLevel: row.riskLevel,
    conversationId: row.conversationId,
    messageId: row.messageId,
    argsPreview: row.argsPreview,
    reason: row.reason,
    status: effectiveState(row, now),
    choice: row.choice,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    decidedAt: row.decidedAt === null ? null : row.decidedAt.toISOString(),
    options: optionsFor(row),
  };
}

export function toChatGrantView(row: ChatGrantRow): ChatGrantView {
  return {
    id: row.id,
    conversationId: row.conversationId,
    pluginSlug: row.pluginSlug,
    toolName: row.toolName,
    riskLevel: row.riskLevel,
    grantedAt: row.grantedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}
