-- ADR-307: the model that writes a Deep research report when the picked one fails or the chat is on Auto.
-- Seeded once by the service on boot (per role, only while the role has no rows).
ALTER TYPE "AssistantModelRole" ADD VALUE IF NOT EXISTS 'DEEP_RESEARCH_WRITER';
