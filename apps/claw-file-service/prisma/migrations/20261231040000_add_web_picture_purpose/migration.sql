-- Picture cards (ADR-359): small copies of pictures from cited pages. Additive; old rows are unchanged.
-- AlterEnum
ALTER TYPE "FilePurpose" ADD VALUE IF NOT EXISTS 'WEB_PICTURE';
