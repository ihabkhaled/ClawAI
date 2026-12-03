-- The admin job list (all users, newest first, paged by createdAt + id) had no index of its own, so
-- every page sorted the whole table. Additive; no data changes.
CREATE INDEX "highlight_jobs_created_at_id_idx" ON "highlight_jobs"("created_at" DESC, "id" DESC);
