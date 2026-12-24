import { HttpStatus } from '@nestjs/common';

import { RUNTIME_V2_RISK_CLASSES } from '../../constants/runtime-v2.constants';
import { RUNTIME_V2_READ_ONLY_REFUSED_CODE } from '../../constants/runtime-v2-failure.constants';
import type { ToolDefinitionDto } from '../../dto/runtime-v2.dto';
import {
  findRequestedDefinition,
  isReadOnlyTool,
  readOnlyRefusedFailure,
  refuseNonReadInvocation,
} from '../runtime-v2-read-only.utility';
import { RuntimeV2ReadOnlyRefusal } from '../runtime-v2-read-only-refusal.error';

const definition = (riskClasses: readonly string[], name = 'workspace.tool'): ToolDefinitionDto =>
  ({
    schemaVersion: '2.0',
    name,
    version: '1.0.0',
    description: 'A tool.',
    operations: ['run'],
    riskClasses,
    targetIds: ['runtime_target_00001'],
    inputSchema: { type: 'object' },
  }) as unknown as ToolDefinitionDto;

describe('refuseNonReadInvocation', () => {
  it.each(['inspect', 'database-read'])('allows a %s tool on a read-only run', (riskClass) => {
    expect(() =>
      refuseNonReadInvocation({ readOnly: true }, definition([riskClass]), 'workspace.tool'),
    ).not.toThrow();
  });

  it.each([
    'workspace-write',
    'external-write',
    'network',
    'process',
    'git-mutate',
    'database-write',
    'browser',
    'elevation',
    'publish',
    'destructive',
  ])('refuses a %s tool on a read-only run', (riskClass) => {
    expect(() =>
      refuseNonReadInvocation({ readOnly: true }, definition([riskClass]), 'workspace.tool'),
    ).toThrow(RuntimeV2ReadOnlyRefusal);
  });

  it('names every risk class, so a class added later is a decision, not an accident', () => {
    const readable = RUNTIME_V2_RISK_CLASSES.filter((riskClass) =>
      isReadOnlyTool(definition([riskClass])),
    );
    expect(readable).toEqual(['inspect', 'database-read']);
  });

  it('refuses a definition that mixes a read with a write', () => {
    expect(() =>
      refuseNonReadInvocation(
        { readOnly: true },
        definition(['inspect', 'workspace-write']),
        'workspace.tool',
      ),
    ).toThrow(RuntimeV2ReadOnlyRefusal);
  });

  it('refuses what it cannot look up or that declares nothing', () => {
    expect(() => refuseNonReadInvocation({ readOnly: true }, undefined, 'x.y')).toThrow(
      RuntimeV2ReadOnlyRefusal,
    );
    expect(() => refuseNonReadInvocation({ readOnly: true }, definition([]), 'x.y')).toThrow(
      RuntimeV2ReadOnlyRefusal,
    );
  });

  it('never touches a run that is not read-only', () => {
    for (const riskClass of RUNTIME_V2_RISK_CLASSES) {
      expect(() =>
        refuseNonReadInvocation({ readOnly: false }, definition([riskClass]), 'workspace.tool'),
      ).not.toThrow();
    }
    expect(() => refuseNonReadInvocation({ readOnly: false }, undefined, 'x.y')).not.toThrow();
  });
});

describe('read-only helpers', () => {
  it('finds the admitted definition by name and version', () => {
    const definitions = [definition(['inspect'], 'a.read'), definition(['process'], 'b.run')];
    expect(findRequestedDefinition(definitions, 'b.run', '1.0.0')?.name).toBe('b.run');
    expect(findRequestedDefinition(definitions, 'b.run', '2.0.0')).toBeUndefined();
  });

  it('ends the run with its own code and a 403', () => {
    const failure = readOnlyRefusedFailure(new RuntimeV2ReadOnlyRefusal('b.run', ['process']));
    expect(failure.code).toBe(RUNTIME_V2_READ_ONLY_REFUSED_CODE);
    expect(failure.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(failure.message).toContain('b.run');
  });
});
