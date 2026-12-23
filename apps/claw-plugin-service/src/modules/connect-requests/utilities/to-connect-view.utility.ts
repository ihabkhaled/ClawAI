import { ConnectRequestState } from '../../../common/enums/connect-request-status.enum';
import { effectiveConnectState } from './map-connect-row.utility';
import type {
  ConnectRequestRow,
  ConnectRequestView,
  EntryFacts,
} from '../types/connect-request.types';

/** The card as the browser and the stream see it. The platform's name and icon come from the curated entry. */
export function toConnectView(
  row: ConnectRequestRow,
  facts: Pick<EntryFacts, 'name' | 'authKind'> & { iconKey: string },
  now: Date,
): ConnectRequestView {
  const status = effectiveConnectState(row, now);
  const open = status === ConnectRequestState.PENDING;
  return {
    id: row.id,
    slug: row.slug,
    name: facts.name,
    iconKey: facts.iconKey,
    authKind: facts.authKind,
    conversationId: row.conversationId,
    messageId: row.messageId,
    reason: row.reason,
    status,
    installId: row.installId,
    neverSuggest: row.neverSuggest,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    decidedAt: row.decidedAt === null ? null : row.decidedAt.toISOString(),
    options: { connect: open, notNow: open, neverSuggest: open },
  };
}
