import { readFileSync } from 'node:fs';

import { CONTEXT_RESEARCH_WORKFLOW } from '../../constants/context-brief.constants';

// 2026-11-29: the context research sent a workflow research-service does not have, every run got a
// 400, and the brief had no sources. The mocked adapter specs could not see it.
describe('research-service contract', () => {
  // Relative to this app's folder, where vitest runs.
  const source = readFileSync(
    '../claw-research-service/src/common/enums/research-workflow-kind.enum.ts',
    'utf8',
  );

  it.each([CONTEXT_RESEARCH_WORKFLOW, 'SEARCH_ONLY'])('has the workflow %s', (workflow) => {
    expect(source).toContain(`= '${workflow}'`);
  });
});
