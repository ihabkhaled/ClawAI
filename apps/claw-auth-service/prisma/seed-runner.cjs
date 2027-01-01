// Run-once machinery for versioned data seeders.
//
// Migrations and seeds still run at container start — but a completed seeder is
// never executed twice, so restarting a replica (or scaling to several) cannot
// re-seed over administrator-edited production rows.
//
// Two independent guards, because either one alone is insufficient:
//   1. A Postgres ADVISORY LOCK serialises concurrent starters. Without it, two
//      replicas booting together both read "not yet seeded" and both insert.
//   2. A SeedExecution row records name+version+checksum. The lock only orders
//      the racers; this is what makes the SECOND run a no-op.
//
// A changed seed requires a NEW version. Editing a completed seeder and hoping
// it re-runs is exactly the failure mode this file exists to prevent — the
// checksum turns that mistake into a loud warning instead of silent drift.

const crypto = require('node:crypto');

// Stable 32-bit advisory-lock key derived from the seeder name, so unrelated
// seeders never block each other.
function advisoryLockKey(name) {
  const digest = crypto.createHash('sha256').update(name).digest();
  // Signed 32-bit range — pg_advisory_lock(bigint) accepts it and it stays
  // stable across processes and releases.
  return digest.readInt32BE(0);
}

function checksumOf(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function withAdvisoryLock(db, name, fn) {
  const key = advisoryLockKey(name);
  // The lock belongs to a session, so one connection holds it from lock to unlock.
  const connection = await db.runtime().connection();
  try {
    await connection.execute(db.raw.sql`SELECT pg_advisory_lock(${key})`.affectedCount().build());
    try {
      return await fn();
    } finally {
      // Released in `finally` so a thrown seeder cannot wedge every future boot.
      await connection.execute(
        db.raw.sql`SELECT pg_advisory_unlock(${key})`.affectedCount().build(),
      );
    }
  } finally {
    await connection.release();
  }
}

// seeder: { name, version, payload, run(db, payload) }
async function runVersionedSeeder(db, seeder) {
  const checksum = checksumOf(seeder.payload);
  return withAdvisoryLock(db, seeder.name, async () => {
    const existing = await db.orm.public.SeedExecution.where({
      name: seeder.name,
      version: seeder.version,
    }).first();
    if (existing && existing.status === 'COMPLETED') {
      if (existing.checksum !== checksum) {
        console.warn(
          `[seed] ${seeder.name} v${seeder.version} already applied with a DIFFERENT checksum. ` +
            'The seed definition changed after it ran — bump the version to apply the change.',
        );
      }
      return { applied: false, reason: 'already-completed' };
    }

    const record = existing
      ? await db.orm.public.SeedExecution.where({ id: existing.id }).updateFirst({
          status: 'RUNNING',
          checksum,
          startedAt: new Date(),
          lastError: null,
        })
      : await db.orm.public.SeedExecution.create({
          name: seeder.name,
          version: seeder.version,
          checksum,
          status: 'RUNNING',
        });

    try {
      const result = await seeder.run(db, seeder.payload);
      await db.orm.public.SeedExecution.where({ id: record.id }).updateFirst({
        status: 'COMPLETED',
        completedAt: new Date(),
      });
      return { applied: true, result };
    } catch (error) {
      // FAILED (not deleted) so the next boot retries this same version rather
      // than treating it as never-attempted.
      await db.orm.public.SeedExecution.where({ id: record.id }).updateFirst({
        status: 'FAILED',
        lastError: String(error && error.message ? error.message : error),
      });
      throw error;
    }
  });
}

module.exports = { runVersionedSeeder, checksumOf, advisoryLockKey };
