-- The research-backed context of a stream or video (2026-11-29): topic, background, terms,
-- facts with their sources and the keywords researched, stored as one feed event of its own kind.
ALTER TYPE "LiveFeedEventKind" ADD VALUE IF NOT EXISTS 'CONTEXT';
