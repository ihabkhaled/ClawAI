# API Reference — Auth Service

Base URL: `http://localhost:4000/api/v1` (via nginx) or `http://localhost:4001/api/v1` (direct)

---

## POST /auth/login

Authenticate a user and receive JWT tokens.

**Auth**: Public
**Request Body**:

```json
{
  "email": "admin@claw.local",
  "password": "<your ADMIN_PASSWORD>"
}
```

**Response 200**:

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "refreshToken": "clxyz123...",
  "user": {
    "id": "clxyz...",
    "email": "admin@claw.local",
    "username": "claw-admin",
    "role": "ADMIN",
    "status": "ACTIVE",
    "languagePreference": "EN",
    "appearancePreference": "SYSTEM"
  }
}
```

**Errors**:

- `401 INVALID_CREDENTIALS` — wrong email or password
- `403 ACCOUNT_SUSPENDED` — account is suspended
- `400 Validation failed` — missing/invalid fields

**curl**:

```bash
curl -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@claw.local","password":"$ADMIN_PASSWORD"}'
```

---

## POST /auth/refresh

Refresh an expired access token using a valid refresh token.

**Auth**: Public
**Request Body**:

```json
{
  "refreshToken": "clxyz123..."
}
```

**Response 200**:

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "refreshToken": "clxyz456..."
}
```

**Errors**:

- `401 INVALID_REFRESH_TOKEN` — token expired or revoked

**Note**: Refresh tokens are rotated on each use. The old token is invalidated.

---

## POST /auth/logout

Invalidate all sessions for the current user.

**Auth**: Bearer token
**Request Body**: None
**Response**: `204 No Content`

**curl**:

```bash
curl -X POST http://localhost:4000/api/v1/auth/logout \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
```

---

## GET /auth/me

Get the current authenticated user's profile.

**Auth**: Bearer token
**Response 200**:

```json
{
  "id": "clxyz...",
  "email": "admin@claw.local",
  "username": "claw-admin",
  "role": "ADMIN",
  "status": "ACTIVE",
  "mustChangePassword": false,
  "languagePreference": "EN",
  "appearancePreference": "SYSTEM",
  "createdAt": "2026-04-01T00:00:00.000Z",
  "updatedAt": "2026-04-01T00:00:00.000Z"
}
```

---

## POST /users

Create a new user account. Admin only.

**Auth**: Bearer token (ADMIN role required)
**Request Body**:

```json
{
  "email": "user@example.com",
  "username": "newuser",
  "password": "SecurePass123!",
  "role": "OPERATOR"
}
```

**Response 201**: SafeUser object (no passwordHash)

**Errors**:

- `409 DUPLICATE_ENTITY` — email or username already exists
- `403 Forbidden` — not admin role

---

## GET /users

List all users with pagination. Admin only.

**Auth**: Bearer token (ADMIN role required)
**Query Parameters**:

- `page` (int, default: 1)
- `limit` (int, default: 20, max: 100)
- `search` (string) — search by email or username
- `role` (enum) — filter by UserRole
- `status` (enum) — filter by UserStatus

**Response 200**:

```json
{
  "data": [{ "id": "...", "email": "...", "username": "...", "role": "VIEWER", ... }],
  "meta": { "page": 1, "limit": 20, "total": 5, "totalPages": 1 }
}
```

---

## GET /users/:id

Get a specific user. Admin only.

**Auth**: Bearer token (ADMIN role required)
**Response 200**: SafeUser object
**Errors**: `404 ENTITY_NOT_FOUND`

---

## PATCH /users/:id

Update a user. Admin only.

**Auth**: Bearer token (ADMIN role required)
**Request Body**: Partial user fields (email, username, status)
**Response 200**: Updated SafeUser

---

## DELETE /users/:id

Deactivate (suspend) a user. Admin only.

**Auth**: Bearer token (ADMIN role required)
**Response 200**: Updated SafeUser with status SUSPENDED
**Errors**: Cannot deactivate yourself

---

## PATCH /users/:id/reactivate

Reactivate a suspended user. Admin only.

**Auth**: Bearer token (ADMIN role required)
**Response 200**: Updated SafeUser with status ACTIVE

---

## PATCH /users/:id/role

Change a user's role. Admin only (`ADMIN_USERS_MANAGE`). Revokes the user's sessions
when the role moves. Giving or taking admin-class authority needs the super
administrator ([ADR-240](../13-adr/adr-240-a-role-change-is-one-locked-write-that-ends-the-sessions.md)).

**Auth**: Bearer token (ADMIN role required)
**Request Body** (exactly one of the two):

```json
{ "role": "OPERATOR" }
```

```json
{ "roleId": "cm0customrole" }
```

**Response 200**: the admin user view, including `role` and `roleId`
**Errors**: 403 `SUPER_ADMIN_REQUIRED`, 404 unknown user or role, 400 `ROLE_NOT_ASSIGNABLE`

---

## PATCH /users/me/preferences

Update the current user's preferences.

**Auth**: Bearer token
**Request Body**:

```json
{
  "languagePreference": "FR",
  "appearancePreference": "DARK"
}
```

**Response 200**: Updated SafeUser

---

## PATCH /users/me/password

Change the current user's password.

**Auth**: Bearer token
**Request Body**:

```json
{
  "currentPassword": "OldPass123!",
  "newPassword": "NewPass456!"
}
```

**Response**: `204 No Content`

**Errors** (all 400): `INVALID_CURRENT_PASSWORD`; `WEAK_PASSWORD`; `SAME_PASSWORD_ERROR` when the new password verifies
against the stored hash (forced and ordinary changes alike).

**Side effect (ADR-233)**: every OTHER login of the account is closed and its access tokens stop working at once; the
session that made the request stays signed in.

**Forced change (ADR-265)**: while `mustChangePassword` is true, every authenticated route of every service answers
`403` with `code` and `errorCode` `PASSWORD_CHANGE_REQUIRED`, except `POST /auth/logout`, `GET /auth/me` and this one.
`POST /auth/login` and `POST /auth/refresh` still work. After a successful change the same access token is accepted at
once. A client must not sign the user out on this code: it sends them to the password change.

---

## GET /admin/users/:userId/abuse

One account's abuse standing (ADR-233): the automatic suspensions, the stored signal buckets and the two evidence flags.
Lifting a suspension is `POST /users/:id/unban`, which also lifts the account's banned-device marks.

**Auth**: Bearer token, role ADMIN, permission `ADMIN_USERS_MANAGE`

**Response 200**:

```json
{
  "autoSuspendEnabled": true,
  "suspensions": [
    {
      "id": "clx...",
      "level": 2,
      "reasonCode": "RATE_LIMIT_TRIPPED",
      "evidence": { "RATE_LIMIT_TRIPPED": 312 },
      "startedAt": "2026-11-28T09:00:00.000Z",
      "endsAt": "2026-11-29T09:00:00.000Z",
      "liftedAt": null,
      "liftedByUserId": null,
      "active": true
    }
  ],
  "signals": [
    {
      "code": "RATE_LIMIT_TRIPPED",
      "source": "auth.http",
      "count": 312,
      "counted": true,
      "bucketStart": "2026-11-28T08:59:00.000Z"
    }
  ],
  "bannedDeviceSignins": 0,
  "tokenReuseEvents": 0
}
```

Counts and ids only: no address, hash, token or reason text. `404` for an unknown account.

Stored signals older than `security.abuse.signalRetentionDays` (default 90, `0` = keep for ever) are deleted, so
`signals`, `bannedDeviceSignins` and `tokenReuseEvents` cover only the rows still kept. The settings are read and written
with `GET /admin/settings` and `PUT /admin/settings/:key` (admin screen `/admin/security/abuse`).

---

## POST /internal/abuse/signals

A service reports that an account's OWN valid token did something abusive (ADR-233). Service-to-service only: `Authorization:
Service <INTER_SERVICE_AUTH_TOKEN>`, never proxied by nginx.

**Request Body** (strict, no other field is accepted):

```json
{ "userId": "clx...", "code": "SSRF_REFUSED", "source": "chat-service" }
```

`code` is one of `RATE_LIMIT_TRIPPED`, `FORBIDDEN_PROBE`, `SSRF_REFUSED`; `TOKEN_REUSE` and `BANNED_DEVICE_SIGNIN` are
auth-service's own and are refused with 400. `source` matches `^[a-z0-9][a-z0-9._-]{0,39}$`.

**Response 202**: `{ "accepted": true }`, always the same whatever it led to. Never report an account for what a caller
did TO it (failed sign-ins, a guessed token): only for what its own token did.

---

## Error codes added by ADR-233

- `403 ACCOUNT_BANNED` on sign-in or refresh now also carries `autoSuspended: true` when the block is an automatic,
  temporary suspension. `bannedUntil` is always set for one. The reason is never on the wire.
- `403 SIGNUP_UNAVAILABLE` on `POST /auth/register`: the device belongs to a permanently banned account. Generic on
  purpose: no reason, no retry hint.

### Update 2026-12-17: `PUT /admin/settings/:key` is audited

Each change writes one `system-setting.changed` log line (actor id, key; the value except for `security.*` keys). Read needs `ADMIN_SYSTEM_VIEW`, write `ADMIN_CREDIT_MANAGE`. The Deep research hub uses it for `deep_research.public`.
