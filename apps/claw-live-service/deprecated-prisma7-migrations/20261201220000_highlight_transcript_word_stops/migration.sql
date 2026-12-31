-- Inner full stops of a transcript row, timed by forced alignment (ADR-247). Additive and nullable:
-- an older image never reads it, and a row without it is cut by the estimated times as before.
-- claw_highlight_worker needs no new grant: it already holds the table.
ALTER TABLE "highlight_transcript_segments" ADD COLUMN "word_stops" JSONB;
