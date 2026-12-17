-- Deep research planner and notes: two admin-picked model roles. A role with no rows is filled with the default models at
-- every boot (AssistantModelService.onModuleInit); an admin's own rows are kept. To stop a step, switch it off in the
-- research settings (research.deepPlanner.enabled, research.deepNotes.enabled); a role with no model and no seed skips it too.
ALTER TYPE "AssistantModelRole" ADD VALUE IF NOT EXISTS 'RESEARCH_PLANNER';
ALTER TYPE "AssistantModelRole" ADD VALUE IF NOT EXISTS 'RESEARCH_NOTES';
