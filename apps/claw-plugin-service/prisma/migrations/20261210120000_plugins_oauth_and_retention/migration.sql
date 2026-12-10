-- OAuth2 PKCE sign-in for plugin installs and user MCP servers, and the indexes the retention job reads.
-- Additive only: new nullable columns, one new table, new indexes.

ALTER TABLE "plugin_credentials"
  ADD COLUMN "refresh_ciphertext" TEXT,
  ADD COLUMN "expires_at" TIMESTAMP(3),
  ADD COLUMN "refresh_locked_until" TIMESTAMP(3);

ALTER TABLE "mcp_server_credentials"
  ADD COLUMN "refresh_ciphertext" TEXT,
  ADD COLUMN "expires_at" TIMESTAMP(3),
  ADD COLUMN "refresh_locked_until" TIMESTAMP(3);

ALTER TABLE "mcp_servers" ADD COLUMN "oauth_config" JSONB;

CREATE TABLE "plugin_oauth_states" (
  "state_hash" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "install_id" TEXT,
  "server_id" TEXT,
  "verifier_ciphertext" TEXT NOT NULL,
  "browser_hash" TEXT NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "plugin_oauth_states_pkey" PRIMARY KEY ("state_hash")
);

CREATE INDEX "plugin_oauth_states_user_id_idx" ON "plugin_oauth_states"("user_id");
CREATE INDEX "plugin_oauth_states_expires_at_idx" ON "plugin_oauth_states"("expires_at");

CREATE INDEX "plugin_invocations_created_at_idx" ON "plugin_invocations"("created_at");
CREATE INDEX "plugin_consent_requests_expires_at_idx" ON "plugin_consent_requests"("expires_at");
