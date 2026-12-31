// Abuse auto-suspension settings and the banned-device backfill (ADR-233, 2026-11-28).
//
// 1. SETTINGS. Makes the ten `security.abuse.*` thresholds, durations, retention and the kill switch VISIBLE as
//    system_settings rows, so an administrator can read and edit them from the settings API without
//    knowing the key names. The code reads the same values as defaults when a row is absent, so this
//    seeder changes nothing about behaviour: it only creates rows that do not exist yet. An
//    administrator's edited value is never overwritten (a duplicate key is skipped), and a
//    cleared value ('') still reads as the default.
// 2. BACKFILL. Every account ALREADY banned for life gets its device hashes marked, so a new sign-up
//    from those devices is refused from the first deploy. ON CONFLICT DO NOTHING makes a rerun a no-op.
//    A timed ban marks nothing: a cooling-off is not a verdict on the machine.
//
// The numbers below are the conservative defaults the ADR states; keep them equal to
// abuse-defense.constants.ts (a spec compares the two).

const SETTING_DEFAULTS = Object.freeze({
  'security.abuse.autoSuspendEnabled': 'true',
  'security.abuse.windowMinutes': '15',
  'security.abuse.rateLimitTrips': '300',
  'security.abuse.forbiddenProbes': '200',
  'security.abuse.ssrfRefusals': '10',
  'security.abuse.firstSuspensionMinutes': '60',
  'security.abuse.secondSuspensionMinutes': '1440',
  'security.abuse.thirdSuspensionMinutes': '10080',
  'security.abuse.escalationWindowDays': '30',
  // v2: how long stored signal buckets are kept; 0 keeps them for ever.
  'security.abuse.signalRetentionDays': '90',
});

const BACKFILL_REASON = 'BACKFILL_LIFETIME_BAN';

const BACKFILL_SQL = (kind, column) => `
  INSERT INTO "banned_device_marks" ("id", "hash_kind", "hash_value", "source_user_id", "reason_code", "created_at")
  SELECT gen_random_uuid()::text, '${kind}', d."${column}", u."id", '${BACKFILL_REASON}', NOW()
  FROM "user_devices" d
  JOIN "users" u ON u."id" = d."user_id"
  WHERE u."banned_at" IS NOT NULL AND u."banned_until" IS NULL
  ON CONFLICT ("hash_kind", "hash_value", "source_user_id", "reason_code") DO NOTHING`;

/** Runs fixed SQL text (no values) and answers how many rows it wrote. */
async function executeText(db, text) {
  const template = Object.assign([text], { raw: [text] });
  const { affectedRows } = await db.execute(db.raw.sql(template).affectedCount().build());
  return affectedRows;
}

async function run(db) {
  const created = await db.orm.public.SystemSetting.createAndCount(
    Object.entries(SETTING_DEFAULTS).map(([key, value]) => ({ key, value })),
    { onConflict: 'skip' },
  );
  const fingerprintMarks = await executeText(db, BACKFILL_SQL('FINGERPRINT', 'fingerprint_hash'));
  const deviceIdMarks = await executeText(db, BACKFILL_SQL('DEVICE_ID', 'device_id_hash'));
  console.warn(
    `[seed] abuse-defense: settings=${created} fingerprintMarks=${fingerprintMarks} deviceIdMarks=${deviceIdMarks}`,
  );
  return { settings: created, fingerprintMarks, deviceIdMarks };
}

module.exports = {
  name: 'abuse-defense',
  // v2 (2026-11-28): adds the signal retention row. v1 already ran on existing installs, so the new
  // row needs a new version; the settings are inserted with duplicates skipped and the backfill is
  // ON CONFLICT DO NOTHING, so running both again changes nothing that exists.
  version: 2,
  payload: { settings: SETTING_DEFAULTS, backfillReason: BACKFILL_REASON },
  run,
  SETTING_DEFAULTS,
  BACKFILL_REASON,
};
