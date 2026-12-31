#!/usr/bin/env node
// Prints the SQL of one Prisma 8 migration (its ops.json) for `psql`. scripts/backup/restore-proof.sh
// uses it to build a service's real tables in a throwaway database, where no node_modules exist.
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) throw new Error('usage: ops-to-sql.mjs <ops.json>');
for (const operation of JSON.parse(readFileSync(file, 'utf8'))) {
  for (const step of operation.execute) {
    // A statement with parameters cannot be replayed as plain text; refuse instead of guessing.
    if (step.params?.length > 0) throw new Error(`${file}: ${operation.id} has SQL parameters`);
    process.stdout.write(`${step.sql}\n;\n`);
  }
}
