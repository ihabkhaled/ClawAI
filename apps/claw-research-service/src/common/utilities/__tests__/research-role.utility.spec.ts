import { describe, expect, it } from 'vitest';

import { ResearchRole } from '../../enums/research-role.enum';
import { parseResearchRole, roleRunsApiLoops, roleRunsJobWorker } from '../research-role.utility';

describe('research role', () => {
  it('is all when unset or blank, so a plain local run still runs jobs', () => {
    expect(parseResearchRole(undefined)).toBe(ResearchRole.ALL);
    expect(parseResearchRole('  ')).toBe(ResearchRole.ALL);
  });

  it.each([ResearchRole.API, ResearchRole.WORKER, ResearchRole.ALL])('reads %s', (role) => {
    expect(parseResearchRole(` ${role} `)).toBe(role);
  });

  it('never lets the two production roles run the same loops', () => {
    expect(roleRunsJobWorker(ResearchRole.API)).toBe(false);
    expect(roleRunsApiLoops(ResearchRole.WORKER)).toBe(false);
    expect(roleRunsJobWorker(ResearchRole.WORKER)).toBe(true);
    expect(roleRunsApiLoops(ResearchRole.API)).toBe(true);
  });

  it('runs everything in all', () => {
    expect(roleRunsJobWorker(ResearchRole.ALL)).toBe(true);
    expect(roleRunsApiLoops(ResearchRole.ALL)).toBe(true);
  });
});
