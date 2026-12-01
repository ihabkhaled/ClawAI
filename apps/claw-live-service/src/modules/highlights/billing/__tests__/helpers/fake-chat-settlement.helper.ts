// chat-service's internal generate and settle routes, reduced to the money rules a replay depends
// on (ADR-250): a caller-settled call holds and never charges by itself; auth reuses only an OPEN
// hold of the same user and request id; a charge or a release moves an open hold once; an unanswered
// settle changes nothing; the sweeper releases holds nobody settled.

import { randomUUID } from 'node:crypto';

export type FakeChatHold = {
  reservationId: string;
  requestId: string;
  state: 'RESERVED' | 'CHARGED' | 'RELEASED';
  chargedMicroUsd: number;
};

export type FakeChatReply = {
  content: string;
  /** What the provider cost the user pays if the reply is charged. */
  costMicroUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  unreportedOutputTokens?: number;
  clamped?: boolean;
};

export type FakeChatAnswer =
  | FakeChatReply
  /** chat refused or failed: its own error body, after it gave its hold back. */
  | { status: number; code?: string }
  /** The connection died: whether chat did the work is unknown; its hold stays open. */
  | { lost: true }
  /** The request never reached chat. */
  | { notSent: true };

const isReply = (answer: FakeChatAnswer): answer is FakeChatReply => 'content' in answer;

export class FakeChatSettlement {
  readonly holds: FakeChatHold[] = [];
  readonly generated: Array<Record<string, unknown>> = [];
  readonly settled: Array<Record<string, unknown>> = [];
  answers: FakeChatAnswer[] = [];
  /** The next N settle requests fail before anything moves (chat or auth unreachable). */
  failSettle = 0;
  /** The next N settle requests move the money and then lose their answer. */
  loseSettleAnswer = 0;
  private readonly costs = new Map<string, number>();

  paidMicroUsd(): number {
    return this.holds.reduce((total, hold) => total + hold.chargedMicroUsd, 0);
  }

  openHolds(): FakeChatHold[] {
    return this.holds.filter((hold) => hold.state === 'RESERVED');
  }

  sweep(): void {
    for (const hold of this.openHolds()) hold.state = 'RELEASED';
  }

  fetch = async (url: string, init: { body: string }): Promise<Response> => {
    const path = new URL(url).pathname;
    const body = JSON.parse(init.body) as Record<string, unknown>;
    return path.endsWith('/settle') ? this.settle(body) : this.generate(body);
  };

  private generate(body: Record<string, unknown>): Response {
    this.generated.push(body);
    const answer = this.answers.shift();
    if (answer === undefined) throw new Error('no scripted answer');
    if ('notSent' in answer) {
      throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
    }
    const hold = this.holdFor(body['requestId'] as string);
    if ('lost' in answer) throw new Error('socket hang up');
    if (!isReply(answer)) {
      // chat releases its hold on every failure of the provider hop.
      hold.state = 'RELEASED';
      return Response.json(
        { statusCode: answer.status, message: 'x', ...(answer.code ? { code: answer.code } : {}) },
        { status: answer.status },
      );
    }
    this.costs.set(hold.reservationId, answer.costMicroUsd ?? 0);
    const usage = {
      promptTokens: answer.inputTokens ?? 10,
      completionTokens: answer.outputTokens ?? 5,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    };
    return Response.json({
      content: answer.content,
      inputTokens: usage.promptTokens,
      outputTokens: usage.completionTokens,
      clamped: answer.clamped ?? false,
      ...(answer.unreportedOutputTokens === undefined
        ? {}
        : { unreportedOutputTokens: answer.unreportedOutputTokens }),
      settlement: { reservationId: hold.reservationId, usage, toolCalls: 0 },
    });
  }

  private holdFor(requestId: string): FakeChatHold {
    const open = this.openHolds().find((hold) => hold.requestId === requestId);
    if (open !== undefined) return open;
    const hold: FakeChatHold = {
      reservationId: randomUUID(),
      requestId,
      state: 'RESERVED',
      chargedMicroUsd: 0,
    };
    this.holds.push(hold);
    return hold;
  }

  private settle(body: Record<string, unknown>): Response {
    this.settled.push(body);
    if (this.failSettle > 0) {
      this.failSettle -= 1;
      return Response.json({ code: 'SETTLEMENT_UNCONFIRMED' }, { status: 503 });
    }
    const ticket = body['settlement'] as { reservationId: string };
    const hold = this.openHolds().find((row) => row.reservationId === ticket.reservationId);
    const charge = body['verdict'] === 'CHARGE';
    if (hold !== undefined) {
      hold.state = charge ? 'CHARGED' : 'RELEASED';
      hold.chargedMicroUsd = charge ? (this.costs.get(hold.reservationId) ?? 0) : 0;
    }
    if (this.loseSettleAnswer > 0) {
      this.loseSettleAnswer -= 1;
      throw new Error('socket hang up');
    }
    return Response.json({
      settled: hold !== undefined,
      ...(hold !== undefined && charge ? { costMicroUsd: hold.chargedMicroUsd } : {}),
    });
  }
}
