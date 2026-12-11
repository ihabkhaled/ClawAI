-- What a file is for. An IMAGE_MASK is the painted area of an image edit: the edit
-- reads it by id, and the owner's file list leaves it out.
--
-- Additive: every existing row becomes LIBRARY. No backfill, because a mask uploaded
-- before this cannot be told apart from a PNG the owner chose to upload.

-- CreateEnum
CREATE TYPE "FilePurpose" AS ENUM ('LIBRARY', 'IMAGE_MASK');

-- AlterTable
ALTER TABLE "files" ADD COLUMN "purpose" "FilePurpose" NOT NULL DEFAULT 'LIBRARY';
