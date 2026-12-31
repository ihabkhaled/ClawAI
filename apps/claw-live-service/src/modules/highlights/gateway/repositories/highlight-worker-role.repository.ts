import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_WORKER_ROLE_LOCK_KEY,
  HIGHLIGHT_WORKER_ROLE_TIMEOUT_MS,
} from '../constants/highlight-worker-grants.constants';

/**
 * Applies the role statements in one transaction, so the worker never sees a half-granted role. The
 * statements are built from constants and a checked verifier; no request value is ever in them.
 */
@Injectable()
export class HighlightWorkerRoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async apply(statements: readonly string[]): Promise<void> {
    await this.prisma.transaction(
      async (tx) => {
        await tx.execute(
          tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${HIGHLIGHT_WORKER_ROLE_LOCK_KEY}))`
            .affectedCount()
            .build(),
        );
        for (const statement of statements) {
          // The whole statement is the template's one literal part: nothing is bound or spliced.
          const literal = Object.assign([statement], { raw: [statement] });
          await tx.execute(tx.raw.sql(literal).affectedCount().build());
        }
      },
      { timeout: HIGHLIGHT_WORKER_ROLE_TIMEOUT_MS },
    );
  }
}
