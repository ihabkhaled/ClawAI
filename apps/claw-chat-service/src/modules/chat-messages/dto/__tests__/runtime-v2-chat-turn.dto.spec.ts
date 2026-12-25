import { runtimeStartSchema } from '../runtime-v2.dto';
import { runtimeStartCarrierMetadata } from '../../utilities/runtime-v2-start-carriers.utility';
import { storedResearchRequest } from '../../utilities/runtime-v2-research.utility';
import { readRunCarriers } from '../../utilities/runtime-v2-run-carriers.utility';

const hash = `sha256:${'a'.repeat(64)}`;
const start = {
  schemaVersion: '2.0',
  threadId: 'thread-000001',
  clientRequestId: 'request-000001',
  idempotencyKey: 'key-00000001',
  prompt: 'Make me a PDF',
  manifestHash: hash,
  toolCatalogHash: hash,
  toolDefinitions: [],
  provider: 'AUTO',
  model: 'AUTO',
  epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
  budget: {
    maxModelTurns: 4,
    maxToolCalls: 0,
    maxToolRounds: 0,
    maxRepairAttempts: 1,
    maxRuntimeMs: 60_000,
    maxOutputBytes: 65_536,
    maxToolResultBytes: 65_536,
  },
};

describe('a run start that is a chat question', () => {
  it('is stored on the first message and read back by the loop', () => {
    const parsed = runtimeStartSchema.parse({ ...start, readOnly: true, chatTurn: true });
    const metadata = runtimeStartCarrierMetadata(parsed, undefined);
    expect(metadata).toMatchObject({ readOnly: true, chatTurn: true });
    expect(readRunCarriers({ metadata })).toMatchObject({ chatTurn: true });
  });

  it('is refused for a run that may write', () => {
    expect(
      runtimeStartSchema.safeParse({ ...start, toolDefinitions: [], chatTurn: true }).success,
    ).toBe(false);
  });
});

describe('a chat question whose client can show a permission card', () => {
  it('is stored beside the question and read back', () => {
    const parsed = runtimeStartSchema.parse({
      ...start,
      readOnly: true,
      chatTurn: true,
      approvalCards: true,
    });
    const metadata = runtimeStartCarrierMetadata(parsed, undefined);
    expect(metadata).toMatchObject({ approvalCards: true });
    expect(metadata).not.toHaveProperty('platformCards');
    expect(readRunCarriers({ metadata })).toMatchObject({ approvalCards: true });
  });

  it('is refused for anything but a chat question', () => {
    expect(
      runtimeStartSchema.safeParse({ ...start, readOnly: true, approvalCards: true }).success,
    ).toBe(false);
  });
});

describe('a run started by another run (a sub-agent)', () => {
  it('stores the parent thread and hands it to the research step', () => {
    const parsed = runtimeStartSchema.parse({
      ...start,
      readOnly: true,
      researchMode: 'AUTO',
      parentThreadId: 'thread-000009',
    });
    const metadata = runtimeStartCarrierMetadata(parsed, parsed.researchMode);
    expect(storedResearchRequest(metadata)).toMatchObject({ parentThreadId: 'thread-000009' });
  });

  it('refuses a parent thread id that is not an id', () => {
    expect(
      runtimeStartSchema.safeParse({ ...start, readOnly: true, parentThreadId: '../x y' }).success,
    ).toBe(false);
  });
});
