-- Platform connections (additive only): OAuth apps and discovery (K1), tool permissions and per-user tools (K2), connect requests (K3).
-- Generated with prisma migrate diff from the schema at HEAD; every statement is a new type, table, column or index.

-- CreateEnum
CREATE TYPE "OAuthTokenAuthMethod" AS ENUM ('CLIENT_SECRET_POST', 'CLIENT_SECRET_BASIC', 'NONE');

-- CreateEnum
CREATE TYPE "ToolPermissionValue" AS ENUM ('ASK', 'ALWAYS', 'NEVER');

-- CreateEnum
CREATE TYPE "ConnectRequestStatus" AS ENUM ('PENDING', 'CONNECTED', 'DECLINED', 'EXPIRED');

-- AlterTable
ALTER TABLE "plugin_oauth_states" ADD COLUMN     "connect_request_id" TEXT,
ADD COLUMN     "issuer" TEXT;

-- CreateTable
CREATE TABLE "plugin_oauth_apps" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "secret_ciphertext" TEXT,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "token_auth_method" "OAuthTokenAuthMethod" NOT NULL DEFAULT 'CLIENT_SECRET_POST',
    "scope_separator" TEXT NOT NULL DEFAULT ' ',
    "extra_authorize_params" JSONB NOT NULL DEFAULT '{}',
    "use_pkce" BOOLEAN NOT NULL DEFAULT true,
    "authorize_url" TEXT,
    "token_url" TEXT,
    "revocation_url" TEXT,
    "created_by" TEXT NOT NULL,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plugin_oauth_apps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_oauth_app_slugs" (
    "slug" TEXT NOT NULL,
    "app_id" TEXT NOT NULL,

    CONSTRAINT "plugin_oauth_app_slugs_pkey" PRIMARY KEY ("slug")
);

-- CreateTable
CREATE TABLE "plugin_oauth_discoveries" (
    "server_key" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plugin_oauth_discoveries_pkey" PRIMARY KEY ("server_key")
);

-- CreateTable
CREATE TABLE "plugin_install_tools" (
    "id" TEXT NOT NULL,
    "install_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "local_name" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "input_schema" JSONB NOT NULL,
    "schema_hash" TEXT NOT NULL,
    "risk_level" "RiskLevel" NOT NULL DEFAULT 'WRITE',
    "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plugin_install_tools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_tool_permissions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "install_id" TEXT NOT NULL,
    "tool_name" TEXT,
    "risk" "RiskLevel",
    "permission" "ToolPermissionValue" NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plugin_tool_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plugin_connect_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "message_id" TEXT,
    "surface" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ConnectRequestStatus" NOT NULL DEFAULT 'PENDING',
    "install_id" TEXT,
    "never_suggest" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "decided_at" TIMESTAMP(3),
    "pending_key" TEXT,

    CONSTRAINT "plugin_connect_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plugin_oauth_apps_name_key" ON "plugin_oauth_apps"("name");

-- CreateIndex
CREATE INDEX "plugin_oauth_app_slugs_app_id_idx" ON "plugin_oauth_app_slugs"("app_id");

-- CreateIndex
CREATE INDEX "plugin_oauth_discoveries_expires_at_idx" ON "plugin_oauth_discoveries"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_install_tools_install_id_name_key" ON "plugin_install_tools"("install_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_install_tools_install_id_local_name_key" ON "plugin_install_tools"("install_id", "local_name");

-- CreateIndex
CREATE INDEX "plugin_tool_permissions_user_id_idx" ON "plugin_tool_permissions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_tool_permissions_install_id_tool_name_key" ON "plugin_tool_permissions"("install_id", "tool_name");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_tool_permissions_install_id_risk_key" ON "plugin_tool_permissions"("install_id", "risk");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_connect_requests_pending_key_key" ON "plugin_connect_requests"("pending_key");

-- CreateIndex
CREATE INDEX "plugin_connect_requests_user_id_status_expires_at_idx" ON "plugin_connect_requests"("user_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "plugin_connect_requests_user_id_slug_never_suggest_idx" ON "plugin_connect_requests"("user_id", "slug", "never_suggest");

-- CreateIndex
CREATE INDEX "plugin_connect_requests_conversation_id_idx" ON "plugin_connect_requests"("conversation_id");

-- CreateIndex
CREATE INDEX "plugin_connect_requests_expires_at_idx" ON "plugin_connect_requests"("expires_at");

-- AddForeignKey
ALTER TABLE "plugin_oauth_app_slugs" ADD CONSTRAINT "plugin_oauth_app_slugs_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "plugin_oauth_apps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plugin_install_tools" ADD CONSTRAINT "plugin_install_tools_install_id_fkey" FOREIGN KEY ("install_id") REFERENCES "plugin_installs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plugin_tool_permissions" ADD CONSTRAINT "plugin_tool_permissions_install_id_fkey" FOREIGN KEY ("install_id") REFERENCES "plugin_installs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

