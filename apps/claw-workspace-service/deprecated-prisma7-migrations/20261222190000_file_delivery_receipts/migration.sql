-- One row per "send me this file" request of the chat, so a reload shows what happened and a second
-- confirm never sends the file again. Holds no address, file name or content.
CREATE TYPE "FileDeliveryState" AS ENUM ('SENDING', 'SENT', 'UNCERTAIN');

CREATE TABLE "file_delivery_receipts" (
  "id"             TEXT NOT NULL,
  "user_id"        VARCHAR(128) NOT NULL,
  "request_id"     VARCHAR(64) NOT NULL,
  "state"          "FileDeliveryState" NOT NULL DEFAULT 'SENDING',
  "channel"        VARCHAR(16) NOT NULL,
  "connector_name" TEXT,
  "url"            TEXT,
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "file_delivery_receipts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "file_delivery_receipts_user_id_request_id_key"
  ON "file_delivery_receipts"("user_id", "request_id");
