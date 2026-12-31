-- YouTube API Services policy III.E.4: an uploaded video's id is refreshed or deleted within 30 days.
-- video_checked_at is when YouTube last confirmed the id (NULL: the row's created_at counts).
-- video_id_removed_at keeps the fact that YouTube once had the video, so it is never sent again.
-- Additive and nullable. The highlight worker holds no grant on this table.
ALTER TABLE "highlight_publications" ADD COLUMN "video_checked_at" TIMESTAMP(3);
ALTER TABLE "highlight_publications" ADD COLUMN "video_id_removed_at" TIMESTAMP(3);
