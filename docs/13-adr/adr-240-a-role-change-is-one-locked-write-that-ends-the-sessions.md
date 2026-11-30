# ADR-240: A role change is one locked write that ends the sessions, and removed defaults stay removed

- Status: Accepted (2026-11-30). Built and proved on the local stack; not deployed.
- Reason: a read of the code before the feature-access program found five role defects. A read-only production
  check the same day found no account with disagreeing role columns and no custom role with users.
- QA: [rbac-role-sync](../qa-evidence/2026-11-30-rbac-role-sync.md).
- Amends [ADR-073](adr-073-super-administrator-authority.md); uses [ADR-112](adr-112-session-revocation-reaches-every-service.md).

## Context

`users.role` (the token claim and the ADMIN bypass) and `users.role_id` (what `/auth/me` and entitlements resolve
permissions from) were written apart:

- `PATCH /users/:id/role` and `PATCH /users/:id` wrote only `role`. A demoted administrator kept every permission,
  and a promoted one had the enum without the permissions. No session was revoked, so the old token kept its bypass.
- No API could assign a custom role, and the auth role guard resolved permissions from the token's enum, so a custom
  role would not have been honoured there.
- All three reconcilers added any missing seed default, so a default an administrator removed came back at boot.
- `/api/v1/admin/plans` asked only for the ADMIN enum.
- A non-super administrator could add `ADMIN_*` to a custom role that already had users.
- Role changes left only a log line. `user.role_changed` was published, but nothing subscribed to it.

## Decision

1. **One writer.** `UserRoleRepository` is the only code that moves a role after sign-up. In one transaction it locks
   the user row and both role rows (`FOR NO KEY UPDATE`, roles in id order), lets the service decide, writes `role`
   and `role_id`, and closes every open session with reason `ACCOUNT_CHANGED`. After commit it closes any session a
   racing refresh opened, and publishes the ids to the revocation cache every service reads (ADR-112). Nothing is
   revoked when neither column moves.
2. **A request names a role as `role` (enum) or `roleId` (any role).** The enum means the system role of that name
   (`OPERATOR` and `VIEWER` have none, so they link to the USER role). A custom role stores the enum `USER`: only the
   ADMIN system role makes an administrator. A custom role with `isAssignable = false` is refused.
3. **Admin authority needs the super administrator.** A role is administrator-class when its enum is `ADMIN` or it
   grants an `ADMIN_*` permission or `PLUGINS_ADMIN`. Giving it, or taking it from someone, needs the super
   administrator. So does editing a custom role with users so that it gains such a permission. The same row lock
   serialises an assignment against a permission edit, so neither check can be raced past.
4. **The auth role guard resolves from the account, not the token.** A non-ADMIN row resolves through `role_id`, so a
   custom role is honoured, and a token issued before a demotion fails the permission check even if Redis missed the
   revocation. An ADMIN row keeps resolving through the ADMIN system role, so no administrator loses a route.
5. **`roles.offered_permissions` records the defaults a system role has been offered.** Add-only mode adds a default
   only when it is not in that list, so a new permission arrives once and a removal stays. The admin write adds what it
   saw and wrote. `SEED_RECONCILE_PERMISSIONS=true` still restores the seed exactly. The boot reconciler uses
   `system-role-reconcile.utility.ts`; both seed scripts use `prisma/role-permission-reconcile.cjs`.
6. **Plan admin routes require `ADMIN_PLANS_MANAGE`.**
7. **The trail is in audit-service.** auth publishes `rbac.role_assigned` and `rbac.role_permissions_changed` (actor,
   target, before, after; ids, slugs and permission names only). audit-service writes `USER_ROLE_ASSIGNED` and
   `ROLE_PERMISSIONS_CHANGED` at severity HIGH. A failed write is retried and then dead-lettered. A broker failure on
   the publishing side does not fail the committed change; the same payload is in the auth log.

## Migration (`20261130210000_role_offered_permissions`)

Adds the column and backfills each system role with its current grants (empty on a fresh database). A default that is
not granted when the migration runs, whether new in this release or removed since the last boot, is added once more.

It changes no user. If `role` and `role_id` disagree about who is an administrator it raises a warning with two
counts. Deploy output may not show a warning, so run the read-only query in the migration file after deploying.
Repair one account by saving its correct role again (`PATCH /api/v1/users/:id/role`), as the super administrator.

## Consequences

- A user whose role changes is signed out everywhere and signs in again.
- Auth's permission-gated routes read the user row once more per request.
- Deploy auth-service and audit-service together. Events published before audit-service has bound its queue are lost
  from the audit log (the auth log keeps them).
- Rollback: the column is additive and an older image ignores it. An older image would again add removed defaults.

## Not covered

Both points below were closed by [ADR-242](adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md)
(2026-11-30): they are super-only now, and a status other than `ACTIVE` revokes every session.

- Status changes, password sets and bans of a user holding an admin-class custom role were not super-only.
- `PATCH /users/:id` with `status: SUSPENDED` did not revoke sessions (`DELETE /users/:id` did).
