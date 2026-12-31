import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { bestOfNMessageSchema } from '../best-of-n-message.dto';
import { consensusMessageSchema } from '../consensus-message.dto';
import { costEnsembleMessageSchema } from '../cost-ensemble-message.dto';
import { decomposeTaskSchema } from '../decompose-task.dto';
import { escalationChainMessageSchema } from '../escalation-chain-message.dto';
import { parallelMessageSchema } from '../parallel-message.dto';
import { pipelineMessageSchema } from '../pipeline-message.dto';
import { repairMessageSchema } from '../repair-message.dto';
import { researchFields } from '../research-fields.dto';
import { rolePackMessageSchema } from '../role-pack-message.dto';
import { verifyMessageSchema } from '../verify-message.dto';

const models = [
  { provider: 'GEMINI', model: 'model-a' },
  { provider: 'OPENAI', model: 'model-b' },
];
const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const deep = { researchMode: ResearchMode.DEEP_RESEARCH };
const consent = {
  confirmedPaid: true,
  confirmedPriceMicroUsd: 1_000_000,
  clientRequestId: REQUEST_ID,
};
const picked = { requestedProvider: 'GEMINI', requestedModel: 'model-a' };

// Deep research is open on every surface that has the research dropdown (ADR-307): each body takes the mode and the
// consent fields, and keeps them for the run.
const bodies = {
  compare: [
    parallelMessageSchema,
    { content: 'A question long enough to pass', models, ...deep, ...consent },
  ],
  consensus: [
    consensusMessageSchema,
    { content: 'A question long enough to pass', models, ...deep, ...consent },
  ],
  escalation: [
    escalationChainMessageSchema,
    {
      content: 'A question long enough to pass',
      chain: models.map((step) => ({ ...step, ...deep })),
      ...consent,
    },
  ],
  repair: [
    repairMessageSchema,
    {
      content: 'A question long enough to pass',
      repairTypes: ['FORMAT'],
      targetProvider: 'GEMINI',
      targetModel: 'model-a',
      ...deep,
      ...consent,
    },
  ],
  decompose: [
    decomposeTaskSchema,
    { content: 'A question long enough to pass', ...picked, ...deep, ...consent },
  ],
  bestOfN: [
    bestOfNMessageSchema,
    { content: 'A question long enough to pass', ...picked, ...deep, ...consent },
  ],
  verify: [
    verifyMessageSchema,
    { content: 'A question long enough to pass', ...picked, ...deep, ...consent },
  ],
  costEnsemble: [
    costEnsembleMessageSchema,
    { content: 'A question long enough to pass', ...picked, ...deep, ...consent },
  ],
  rolePack: [
    rolePackMessageSchema,
    { content: 'A question long enough to pass', ...picked, ...deep, ...consent },
  ],
  pipeline: [
    pipelineMessageSchema,
    {
      content: 'A question long enough to pass',
      template: 'analyze-reason-format',
      ...picked,
      ...deep,
      ...consent,
    },
  ],
} as const;

describe('Deep research on every surface body', () => {
  it('is accepted by the shared research fields', () => {
    expect(researchFields.researchMode.safeParse(ResearchMode.DEEP_RESEARCH).success).toBe(true);
  });

  it.each(Object.entries(bodies))(
    '%s keeps the mode and the consent fields',
    (_name, [schema, body]) => {
      const parsed = schema.safeParse(body);

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data).toMatchObject(consent);
      }
    },
  );

  it.each(Object.entries(bodies))('%s keeps quoted options only', (_name, [schema, body]) => {
    const option = { key: 'SECOND_REVIEW', priceMicroUsd: 500_000, plannedUnits: 1 };
    const kept = schema.safeParse({ ...body, deepResearchOptions: [option] });

    expect(kept.success && kept.data).toMatchObject({ deepResearchOptions: [option] });
    expect(
      schema.safeParse({ ...body, deepResearchOptions: [{ ...option, key: 'BASE' }] }).success,
    ).toBe(false);
  });

  it.each(Object.entries(bodies))('%s refuses a malformed request id', (_name, [schema, body]) => {
    expect(schema.safeParse({ ...body, clientRequestId: 'not-a-uuid' }).success).toBe(false);
  });

  it.each(Object.entries(bodies))(
    '%s keeps the language and date choice',
    (_name, [schema, body]) => {
      const scope = {
        languageScope: 'CHOSEN',
        researchLanguages: ['de'],
        dateScope: 'CUSTOM',
        dateFrom: '2026-01-01',
      };
      const kept = schema.safeParse({ ...body, ...scope });

      expect(kept.success && kept.data).toMatchObject(scope);
      expect(schema.safeParse({ ...body, dateFrom: 'yesterday' }).success).toBe(false);
    },
  );
});
