/* In-memory stand-in for the repository, with the same conditional-update rules. */
import { type FakeEvent, type FakeRow } from './support-fake-queue.types';

const RUNNING = new Set(['STARTING', 'GENERATING_CONTENT', 'CONVERTING', 'FINALIZING']);
const FINISHED = new Set(['COMPLETED', 'FAILED', 'TIMED_OUT', 'CANCELLED']);

export class FakeFileGenerationRepository {
  readonly rows = new Map<string, FakeRow>();
  readonly events: FakeEvent[] = [];
  private sequence = 0;

  async create(
    data: Record<string, unknown>,
    events: ReadonlyArray<Record<string, unknown>> = [],
  ): Promise<FakeRow> {
    const id = `g${String(++this.sequence)}`;
    const row = {
      kind: 'DOCUMENT',
      renderOptions: null,
      title: null,
      startedAt: null,
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      assets: [],
      ...data,
      id,
      status: 'QUEUED',
    } as unknown as FakeRow;
    this.rows.set(id, row);
    this.log(id, events);
    return { ...row };
  }

  async findById(id: string): Promise<FakeRow | null> {
    const row = this.rows.get(id);
    return row === undefined ? null : { ...row };
  }

  async claim(id: string, startedAt: Date): Promise<boolean> {
    return this.update(id, (row) => row.status === 'QUEUED', { status: 'STARTING', startedAt });
  }

  async transitionAttempt(
    id: string,
    startedAt: Date,
    status: string,
    extra: Record<string, unknown> = {},
  ): Promise<boolean> {
    return this.update(id, (row) => row.startedAt === startedAt && RUNNING.has(row.status), {
      status,
      ...extra,
    });
  }

  async releaseAttempt(id: string, startedAt: Date): Promise<boolean> {
    return this.transitionAttempt(id, startedAt, 'QUEUED', { startedAt: null });
  }

  async requeue(
    id: string,
    from: string[],
    events: ReadonlyArray<Record<string, unknown>> = [],
  ): Promise<boolean> {
    const moved = this.update(id, (row) => from.includes(row.status), {
      status: 'QUEUED',
      errorCode: null,
      errorMessage: null,
      errorParams: null,
      lossNotes: [],
      resultInfo: null,
      startedAt: null,
    });
    this.log(id, moved ? events : []);
    return moved;
  }

  async transitionStale(
    id: string,
    statuses: string[],
    before: Date,
    data: Record<string, unknown>,
  ): Promise<boolean> {
    return this.update(id, (row) => statuses.includes(row.status) && row.updatedAt < before, data);
  }

  async findNextQueued(kinds: string[]): Promise<{ id: string; kind: string } | null> {
    return (
      [...this.rows.values()].find((row) => row.status === 'QUEUED' && kinds.includes(row.kind)) ??
      null
    );
  }

  async findStaleIds(
    statuses: string[],
    before: Date,
    take: number,
    kinds?: string[],
  ): Promise<string[]> {
    return this.ids(
      (row) =>
        statuses.includes(row.status) &&
        row.updatedAt < before &&
        (kinds === undefined || kinds.includes(row.kind)),
    ).slice(0, take);
  }

  async countActiveByUser(userId: string): Promise<number> {
    return this.ids(
      (row) => row.userId === userId && (row.status === 'QUEUED' || RUNNING.has(row.status)),
    ).length;
  }

  async createEvent(data: Omit<FakeEvent, 'id'>): Promise<void> {
    this.events.push({ ...data, id: `e${String(++this.sequence)}` });
  }

  async countFlaggedEvents(generationId: string, flag: string): Promise<number> {
    return this.events.filter(
      (event) =>
        event.generationId === generationId && Reflect.get(event.payloadJson ?? {}, flag) === true,
    ).length;
  }

  async findReservationFeature(
    generationId: string,
  ): Promise<{ feature: string | undefined } | null> {
    const last = [...this.events]
      .reverse()
      .find((e) => e.generationId === generationId && e.payloadJson?.['reservationId']);
    return last === undefined
      ? null
      : { feature: last.payloadJson?.['feature'] as string | undefined };
  }

  async findByReservation(userId: string, reservationId: string): Promise<FakeRow | null> {
    const found = [...this.rows.values()]
      .reverse()
      .find(
        (row) =>
          row.userId === userId &&
          this.events.some(
            (e) => e.generationId === row.id && e.payloadJson?.['reservationId'] === reservationId,
          ),
      );
    return found === undefined ? null : { ...found };
  }

  async openTokenHold(generationId: string, payloadJson: Record<string, unknown>): Promise<string> {
    await this.createEvent({ generationId, payloadJson });
    return this.events.at(-1)?.id ?? '';
  }

  async findOpenTokenHolds(
    generationId: string,
  ): Promise<Array<{ eventId: string; payload: Record<string, unknown> }>> {
    return this.events
      .filter((e) => e.generationId === generationId && e.payloadJson?.['tokensOpen'] === true)
      .map((e) => ({ eventId: e.id, payload: e.payloadJson ?? {} }));
  }

  async hasReservation(generationId: string, reservationId: string): Promise<boolean> {
    return this.events.some(
      (e) => e.generationId === generationId && e.payloadJson?.['reservationId'] === reservationId,
    );
  }

  async findPendingReservations(generationId: string): Promise<
    Array<{
      eventId: string;
      reservationId: string;
      feature: unknown;
      delivered: boolean;
      turnedAway: boolean;
    }>
  > {
    return this.events
      .filter((e) => e.generationId === generationId && e.payloadJson?.['pending'] === true)
      .map((e) => ({
        eventId: e.id,
        reservationId: String(e.payloadJson?.['reservationId']),
        feature: e.payloadJson?.['feature'],
        delivered: e.payloadJson?.['delivered'] === true,
        turnedAway: e.payloadJson?.['turnedAway'] === true,
      }));
  }

  async findUnsettledGenerationIds(_take: number, flag = 'pending'): Promise<string[]> {
    return this.ids(
      (row) =>
        FINISHED.has(row.status) &&
        this.events.some(
          (e) => e.generationId === row.id && Reflect.get(e.payloadJson ?? {}, flag) === true,
        ),
    );
  }

  async updateEventPayload(eventId: string, payloadJson: Record<string, unknown>): Promise<void> {
    const event = this.events.find((candidate) => candidate.id === eventId);
    if (event !== undefined) {
      event.payloadJson = payloadJson;
    }
  }

  async createAsset(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    const asset = { ...data, id: `a${String(++this.sequence)}`, createdAt: new Date() };
    this.rows.get(String(data['generationId']))?.assets.push(asset);
    return asset;
  }

  async setAssetUrls(id: string, url: string): Promise<Record<string, unknown>> {
    const asset = [...this.rows.values()].flatMap((row) => row.assets).find((a) => a['id'] === id);
    return Object.assign(asset ?? {}, { url, downloadUrl: url });
  }

  async deleteAsset(id: string): Promise<void> {
    for (const row of this.rows.values()) {
      row.assets = row.assets.filter((asset) => asset['id'] !== id);
    }
  }

  private log(generationId: string, payloads: ReadonlyArray<Record<string, unknown>>): void {
    for (const payloadJson of payloads) {
      this.events.push({ generationId, payloadJson, id: `e${String(++this.sequence)}` });
    }
  }

  private ids(match: (row: FakeRow) => boolean): string[] {
    return [...this.rows.values()].filter(match).map((row) => row.id);
  }

  private update(
    id: string,
    when: (row: FakeRow) => boolean,
    data: Record<string, unknown>,
  ): boolean {
    const row = this.rows.get(id);
    if (row === undefined || !when(row)) {
      return false;
    }
    Object.assign(row, data, { updatedAt: new Date() });
    return true;
  }
}
