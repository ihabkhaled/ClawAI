/** Where a "connect this platform first" request is. Mirrors the Prisma enum; PENDING is the only state a user can decide from. */
export enum ConnectRequestState {
  PENDING = 'PENDING',
  CONNECTED = 'CONNECTED',
  DECLINED = 'DECLINED',
  EXPIRED = 'EXPIRED',
}
