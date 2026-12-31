-- ADR-252: the model that compares research sources (claims without a figure, other languages).
-- Not seeded: the role stays empty, so the comparison is off, until an admin chooses a model.
ALTER TYPE "AssistantModelRole" ADD VALUE IF NOT EXISTS 'RESEARCH_VALIDATION';
