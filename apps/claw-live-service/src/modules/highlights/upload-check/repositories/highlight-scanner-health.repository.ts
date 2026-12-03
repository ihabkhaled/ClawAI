import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_SCANNER_HEALTH_ID } from '../constants/highlight-upload-check.constants';
import type {
  HighlightScannerHealthRecord,
  HighlightScannerHealthRow,
  HighlightScannerProbe,
} from '../types/highlight-upload-check.types';

/**
 * The one row of `highlight_scanner_health`: the isolated worker writes it with its restricted role, the API role
 * reads it for `/health`. Times are UTC like every Prisma DateTime.
 */
@Injectable()
export class HighlightScannerHealthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(probe: HighlightScannerProbe): Promise<void> {
    const builtSeconds =
      probe.signatureBuiltAt === null ? null : probe.signatureBuiltAt.getTime() / 1000;
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO highlight_scanner_health (id, reachable, signature_version, signature_built_at, checked_at)
      VALUES (${HIGHLIGHT_SCANNER_HEALTH_ID}, ${probe.reachable}, ${probe.signatureVersion}::integer,
              timezone('utc', to_timestamp(${builtSeconds}::double precision)), timezone('utc', now()))
      ON CONFLICT (id) DO UPDATE
         SET reachable = EXCLUDED.reachable,
             signature_version = EXCLUDED.signature_version,
             signature_built_at = EXCLUDED.signature_built_at,
             checked_at = EXCLUDED.checked_at`);
  }

  async read(): Promise<HighlightScannerHealthRecord | null> {
    const rows = await this.prisma.$queryRaw<HighlightScannerHealthRow[]>(Prisma.sql`
      SELECT reachable, signature_built_at, checked_at
        FROM highlight_scanner_health
       WHERE id = ${HIGHLIGHT_SCANNER_HEALTH_ID}`);
    const row = rows[0];
    return row === undefined
      ? null
      : {
          reachable: row.reachable,
          signatureBuiltAt: row.signature_built_at,
          checkedAt: row.checked_at,
        };
  }
}
