-- What a paused Deep research job is waiting for: the second limit accepted at the start, the last top-up asked of
-- auth-service, and "finish now". Additive and empty on every existing row: an older image never reads them.
ALTER TABLE "research_jobs" ADD COLUMN "secondLimitMicroUsd" BIGINT,
ADD COLUMN "topUpKey" TEXT,
ADD COLUMN "topUpMicroUsd" BIGINT,
ADD COLUMN "finishReason" TEXT;
