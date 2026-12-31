#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/3bc63312598d1ff5dc1146a4933507df02aa9f5f5aaa41909aabea5c3a25ddd7/contract';
import startContract from '../../snapshots/3bc63312598d1ff5dc1146a4933507df02aa9f5f5aaa41909aabea5c3a25ddd7/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c396a1b62cd95a6f8ea5b77c20c736b0fe3eb8ad08bf8a2501ed3aceced12559/contract';
import endContract from '../../snapshots/c396a1b62cd95a6f8ea5b77c20c736b0fe3eb8ad08bf8a2501ed3aceced12559/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'research_jobs',
        column: col('expiryNoticeAt', 'timestamp(3)', {
          codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
