import { ConnectRequestState } from '../../../common/enums/connect-request-status.enum';
import type { ConnectRequestRow, ConnectRowDb } from '../types/connect-request.types';

export function mapConnectRow(row: ConnectRowDb): ConnectRequestRow {
  return { ...row, status: ConnectRequestState[row.status as keyof typeof ConnectRequestState] };
}

/** A PENDING row past its deadline reads EXPIRED, whether or not a sweep has written that yet. */
export function effectiveConnectState(row: ConnectRequestRow, now: Date): ConnectRequestState {
  return row.status === ConnectRequestState.PENDING && row.expiresAt <= now
    ? ConnectRequestState.EXPIRED
    : row.status;
}
