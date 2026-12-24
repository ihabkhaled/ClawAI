import type { AssembledContext } from '../../types/context.types';
import {
  searchFirstQuery,
  turnAlreadySearched,
  turnWebSearchOff,
  withToolHonestyNote,
} from '../turn-web-search.utility';

const turn = (metadata: unknown, extra: Partial<AssembledContext> = {}): AssembledContext =>
  ({
    systemPrompt: 'Be brief.',
    threadMessages: [
      { role: 'USER', content: 'old', metadata: { researchMode: 'AUTO', research: {} } },
      { role: 'ASSISTANT', content: 'a', metadata: null },
      { role: 'USER', content: 'now', metadata },
    ],
    researchEvidence: [],
    researchRequested: false,
    ...extra,
  }) as unknown as AssembledContext;

describe('turnWebSearchOff', () => {
  it.each([
    [null, true],
    [{}, true],
    [{ researchMode: 'NONE' }, true],
    [{ researchMode: 'AUTO' }, false],
    [{ researchMode: 'SEARCH' }, false],
  ])('reads the latest user turn only (%j)', (metadata, off) => {
    expect(turnWebSearchOff(turn(metadata))).toBe(off);
  });
});

describe('turnAlreadySearched', () => {
  it('is false for a turn nothing has searched', () => {
    expect(turnAlreadySearched(turn({ researchMode: 'AUTO' }))).toBe(false);
  });

  it.each([
    turn({ research: { runId: 'r' } }),
    turn(null, { ownSearchRan: true }),
    turn(null, { researchRequested: true }),
  ])('is true once our own search ran or was asked for', (context) => {
    expect(turnAlreadySearched(context)).toBe(true);
  });
});

describe('searchFirstQuery on a connected-app turn', () => {
  const app: Partial<AssembledContext> = { pluginRefs: [{ installId: 'github', label: 'GitHub' }] };

  it('keeps the public words of a picked search and drops ticket keys and slugs', () => {
    const context = turn({ researchMode: 'SEARCH' }, app);

    expect(searchFirstQuery(context, 'ABC-12 and clawai-throwaway-1224 versus Node 22.1')).toBe(
      'and versus Node 22.1',
    );
  });

  it('runs no search when only private names are left', () => {
    const context = turn({ researchMode: 'SEARCH' }, app);

    expect(searchFirstQuery(context, 'owner/repo file.txt now')).toBeNull();
  });

  it('leaves an ordinary turn as typed', () => {
    expect(searchFirstQuery(turn({ researchMode: 'AUTO' }), 'owner/repo now')).toBe(
      'owner/repo now',
    );
  });
});

describe('withToolHonestyNote', () => {
  it('keeps the prompt and tells a model with vendor tools not to claim what it did not do', () => {
    const noted = withToolHonestyNote(turn({ researchMode: 'AUTO' }), 'GEMINI').systemPrompt;

    expect(noted).toMatch(/^Be brief\./u);
    expect(noted).toContain('you cannot run code');
    expect(noted).not.toContain('Web research is off');
  });

  it('also says the web is off when the user switched it off', () => {
    expect(withToolHonestyNote(turn(null), 'OPENAI').systemPrompt).toContain('Web research is off');
  });

  it('leaves other providers alone', () => {
    const context = turn(null);
    expect(withToolHonestyNote(context, 'FILE_GENERATION')).toBe(context);
  });
});
