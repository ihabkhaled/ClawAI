-- Picture cards (ADR-359): the address of the picture a page names for itself (og:image). Additive; old rows stay null.
-- AlterTable
ALTER TABLE "page_cache" ADD COLUMN "pictureUrl" TEXT;
-- A cited address is often the one after redirects, so pictures are also looked up by it.
-- CreateIndex
CREATE INDEX "page_cache_finalUrl_idx" ON "page_cache" USING HASH ("finalUrl");
