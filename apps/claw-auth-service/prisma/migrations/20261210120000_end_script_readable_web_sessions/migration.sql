-- ADR-279: the web app kept its refresh token in browser storage, where any injected script could read it.
-- It now lives in an HttpOnly cookie. Every token issued the old way may already have been copied, so every
-- open web session ends once. VS Code, CLI and other API clients keep their sessions.
UPDATE "sessions"
SET "revoked_at" = CURRENT_TIMESTAMP,
    "terminated_at" = CURRENT_TIMESTAMP,
    "termination_reason" = 'ACCOUNT_CHANGED',
    "updated_at" = CURRENT_TIMESTAMP
WHERE "client_kind" = 'WEB'
  AND "revoked_at" IS NULL;
