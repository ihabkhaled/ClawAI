-- A refund intention is written before the paid call it may give back. Additive and repeatable.
ALTER TYPE "VideoStoryRefundState" ADD VALUE IF NOT EXISTS 'OPEN' BEFORE 'PENDING';
