-- Where the text of a memory came from. Additive and nullable: an existing row has no value (not known), and the
-- previous version of the service keeps reading and writing these tables during a deploy.
CREATE TYPE "MemoryTextOrigin" AS ENUM ('OWN', 'OUTSIDE');

ALTER TABLE "memory_records" ADD COLUMN "text_origin" "MemoryTextOrigin";

ALTER TABLE "memory_suggestions" ADD COLUMN "text_origin" "MemoryTextOrigin";
