-- Values the owner consented to publish despite the sensitive-details scan (hashes only).
ALTER TABLE "thread_publications" ADD COLUMN "safety_consents" JSONB NOT NULL DEFAULT '[]';
