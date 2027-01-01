-- Records which default permissions each system role has already been offered, so a default an
-- administrator removes is not added again by the boot reconciler or the two seed scripts.
--
-- Backfill = each system role's CURRENT grants. A default that is not granted at migration time
-- (a permission new in this release, or one removed since the last boot) is offered once more and
-- recorded; removing it after that stays. A fresh database has no roles here, so the ledger starts empty.
ALTER TABLE "roles" ADD COLUMN "offered_permissions" TEXT[] DEFAULT ARRAY[]::TEXT[];

UPDATE "roles" AS r
SET "offered_permissions" = ARRAY(
    SELECT rp."permission"
    FROM "role_permissions" AS rp
    WHERE rp."role_id" = r."id"
    ORDER BY rp."permission"
)
WHERE r."is_system" = TRUE;

-- Report only, never repair. Before this release a role change wrote users.role and left users.role_id
-- behind, so a row can disagree about who is an administrator. This migration does NOT change any user:
-- a person decides. Saving the correct role again through PATCH /api/v1/users/:id/role rewrites both
-- columns. Read-only check, before or after deploy:
--   SELECT u."id", u."role", r."slug" FROM "users" u JOIN "roles" r ON r."id" = u."role_id"
--   WHERE (u."role" = 'ADMIN') <> (r."slug" = 'ADMIN' AND r."is_system");
DO $$
DECLARE
    admin_without_admin_role INTEGER;
    non_admin_with_admin_role INTEGER;
BEGIN
    SELECT COUNT(*) INTO admin_without_admin_role
    FROM "users" u JOIN "roles" r ON r."id" = u."role_id"
    WHERE u."role" = 'ADMIN' AND NOT (r."slug" = 'ADMIN' AND r."is_system");

    SELECT COUNT(*) INTO non_admin_with_admin_role
    FROM "users" u JOIN "roles" r ON r."id" = u."role_id"
    WHERE u."role" <> 'ADMIN' AND r."slug" = 'ADMIN' AND r."is_system";

    IF admin_without_admin_role > 0 OR non_admin_with_admin_role > 0 THEN
        RAISE WARNING 'role columns disagree: % ADMIN user(s) without the ADMIN role, % non-ADMIN user(s) holding the ADMIN role. Nothing was changed.',
            admin_without_admin_role, non_admin_with_admin_role;
    END IF;
END $$;
