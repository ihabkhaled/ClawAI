-- A mark can now expire: an attack block refuses sign-in and sign-up only until expires_at.
-- NULL keeps the lifetime-ban behaviour (no expiry).
ALTER TABLE "banned_device_marks" ADD COLUMN "expires_at" TIMESTAMP(3);
-- One row per reason: an attack block and a lifetime ban never overwrite each other.
DROP INDEX IF EXISTS "banned_device_marks_hash_kind_hash_value_source_user_id_key";
CREATE UNIQUE INDEX "banned_device_marks_identity_reason_key"
  ON "banned_device_marks"("hash_kind", "hash_value", "source_user_id", "reason_code");
