import { randomUUID } from 'node:crypto';

// auth-service's credit routes, reduced to the rules a replay depends on (verified in
// credit-reservation.manager.ts and weighted-usage.repository.ts): reserve reuses a hold only while
// it is RESERVED (no unique requestId), finalize and release act only on a RESERVED row, a fixed
// price settles min(price, held), and the sweeper releases old holds.

export type FakeHold = {
  reservationId: string;
  userId: string;
  requestId: string;
  surface: string;
  state: 'RESERVED' | 'FINALIZED' | 'RELEASED';
  heldMicroUsd: number;
  chargedMicroUsd: number;
};

export class FakeAuthCredit {
  readonly holds: FakeHold[] = [];
  readonly requests: Array<{ path: string; body: Record<string, unknown> }> = [];
  balanceMicroUsd = 10_000_000;
  unmetered = false;
  down = false;
  /** The next N finalize requests fail with a 500 before anything moves. */
  failFinalize = 0;

  /** What the user has actually paid. */
  paidMicroUsd(): number {
    return this.holds.reduce((total, hold) => total + hold.chargedMicroUsd, 0);
  }

  openHolds(): FakeHold[] {
    return this.holds.filter((hold) => hold.state === 'RESERVED');
  }

  /** What the credit sweeper does to a hold older than 15 minutes. */
  sweep(): void {
    for (const hold of this.openHolds()) hold.state = 'RELEASED';
  }

  fetch = async (url: string, init: { body: string }): Promise<Response> => {
    const path = new URL(url).pathname;
    const body = JSON.parse(init.body) as Record<string, unknown>;
    this.requests.push({ path, body });
    if (this.down) return new Response('{}', { status: 503 });
    if (path.endsWith('/reserve')) return this.reserve(body);
    if (path.endsWith('/finalize')) return this.finalize(body);
    return this.release(body);
  };

  private reserve(body: Record<string, unknown>): Response {
    const amount = body['fixedCostMicroUsd'] as number;
    if (this.unmetered) {
      return Response.json({ metered: false, reason: 'ADMIN_BYPASS', maxOutputTokens: 1 });
    }
    const open = this.openHolds().find(
      (hold) => hold.userId === body['userId'] && hold.requestId === body['requestId'],
    );
    const reserved = this.openHolds().reduce((total, hold) => total + hold.heldMicroUsd, 0);
    if (open === undefined && amount > this.balanceMicroUsd - this.paidMicroUsd() - reserved) {
      return Response.json({ errorCode: 'PAYG_CREDIT_EXHAUSTED' }, { status: 402 });
    }
    const hold = open ?? {
      reservationId: randomUUID(),
      userId: body['userId'] as string,
      requestId: body['requestId'] as string,
      surface: body['surface'] as string,
      state: 'RESERVED' as const,
      heldMicroUsd: amount,
      chargedMicroUsd: 0,
    };
    if (open === undefined) this.holds.push(hold);
    return Response.json({
      metered: true,
      reservationId: hold.reservationId,
      maxOutputTokens: 1,
      clamped: false,
      heldMicroUsd: hold.heldMicroUsd,
      availableAfterMicroUsd: 0,
    });
  }

  private finalize(body: Record<string, unknown>): Response {
    if (this.failFinalize > 0) {
      this.failFinalize -= 1;
      return new Response('{}', { status: 500 });
    }
    const hold = this.openHolds().find((row) => row.reservationId === body['reservationId']);
    if (hold === undefined) return Response.json({ settled: false, billingMode: 'UNKNOWN' });
    hold.state = 'FINALIZED';
    hold.chargedMicroUsd = Math.min(body['fixedCostMicroUsd'] as number, hold.heldMicroUsd);
    return Response.json({ settled: true, billingMode: 'SUBSCRIPTION' });
  }

  private release(body: Record<string, unknown>): Response {
    const hold = this.openHolds().find((row) => row.reservationId === body['reservationId']);
    if (hold !== undefined) hold.state = 'RELEASED';
    return new Response(null, { status: 204 });
  }
}
