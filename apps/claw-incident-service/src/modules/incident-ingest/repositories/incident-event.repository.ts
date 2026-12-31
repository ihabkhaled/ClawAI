import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  IncidentEventToStore,
  IncidentStoreResult,
} from '../../incidents/types/incident-event.types';
import { toEventRow } from '../utilities/incident-event-row.utility';

@Injectable()
export class IncidentEventRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inserts what is new. The primary key decides, in one statement, so two copies of a batch racing each other still
   * give one row. A repeat never changes a stored row except its mismatch counter.
   */
  async storeOnce(rows: readonly IncidentEventToStore[]): Promise<IncidentStoreResult> {
    const firstById = new Map<string, IncidentEventToStore>();
    const repeated: IncidentEventToStore[] = [];
    for (const row of rows) {
      if (firstById.has(row.event.event_id)) {
        repeated.push(row);
      } else {
        firstById.set(row.event.event_id, row);
      }
    }

    const created = await this.prisma.orm.public.IncidentEvent.select('eventId').createAll(
      [...firstById.values()].map((row) => toEventRow(row)),
      { onConflict: 'skip' },
    );
    const stored = new Set(created.map((row) => row.eventId));
    const duplicates = [
      ...repeated,
      ...[...firstById.values()].filter((row) => !stored.has(row.event.event_id)),
    ];
    return {
      storedIds: [...stored],
      duplicateIds: [...new Set(duplicates.map((row) => row.event.event_id))],
      mismatchedIds: duplicates.length === 0 ? [] : await this.countMismatches(duplicates),
    };
  }

  /** The counter moves only on the sender's own row: an id of another account is a duplicate and nothing more. */
  private async countMismatches(duplicates: readonly IncidentEventToStore[]): Promise<string[]> {
    const existing = await this.prisma.orm.public.IncidentEvent.where((event) =>
      event.eventId.in(duplicates.map((row) => row.event.event_id)),
    )
      .select('eventId', 'contentHash')
      .all();
    const hashById = new Map(existing.map((row) => [row.eventId, row.contentHash]));
    const changed = duplicates.filter((row) => {
      const hash = hashById.get(row.event.event_id);
      return hash !== undefined && hash !== row.contentHash;
    });
    const [first] = changed;
    if (first === undefined) return [];

    const mismatchedIds = [...new Set(changed.map((row) => row.event.event_id))];
    await this.prisma.orm.public.IncidentEvent.where({ userId: first.sender.userId })
      .where((event) => event.eventId.in(mismatchedIds))
      .updateAndCount((event, { fns }) => ({
        mismatchCount: fns.raw`${event.mismatchCount} + ${1}`.returns('pg/int4@1'),
      }));
    return mismatchedIds;
  }
}
