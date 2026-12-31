// 2026-12-01: the research evaluation found researched answers with no [n] at all (a weather answer that named its
// site instead, a one-page summary). The only citation rule said "cite sources as [n]": nothing said where, that a
// one-page summary needs it too, or that a site name is not a citation. And a research turn that found NOTHING was
// told "the pages above were fetched ... cite it as [n]", which asks for invented citations.
import { vi } from 'vitest';

import { type ChatMessage } from '../../../../generated/prisma';
import {
  RESEARCH_CITATION_RULE,
  RESEARCH_GROUNDING_NO_SOURCE_REMINDER,
  RESEARCH_GROUNDING_REMINDER,
} from '../../constants/research-grounding.constants';
import { RESEARCH_ENRICHER_EMPTY_RESULTS_BLOCK } from '../../constants/research-enricher.constants';
import { type AssembledContext, type ResearchEvidenceCitation } from '../../types/context.types';
import { injectResearchEvidenceIntoContext } from '../../utilities/research-prompt.utility';
import { ContextAssemblyManager } from '../context-assembly.manager';

const manager = new ContextAssemblyManager(
  { select: vi.fn() } as never,
  { retrieve: vi.fn() } as never,
  { needsWeb: vi.fn() } as never,
  { hasResearchAccess: vi.fn() } as never,
);

const base = (overrides: Partial<AssembledContext> = {}): AssembledContext =>
  ({
    userId: 'u1',
    systemPrompt: null,
    threadMessages: [
      { id: 'm1', threadId: 't1', role: 'USER', content: 'Summarise it', metadata: null },
    ] as unknown as ChatMessage[],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchWarnings: [],
    researchRequested: false,
    researchToolsUsed: [],
    tokenBudget: 100_000,
    modelBudget: {} as never,
    conversationManifest: {} as never,
    crossThread: { selections: [] } as never,
    ...overrides,
  }) as AssembledContext;

const EVIDENCE = [
  { id: 'a', title: 'A page', url: 'https://a.example', snippet: 'text' },
] as unknown as ResearchEvidenceCitation[];

const lastUserTurn = (context: AssembledContext): string => {
  const messages = manager.buildChatMessages(context);
  return String(messages.at(-1)?.content);
};
const system = (context: AssembledContext): string =>
  String(manager.buildChatMessages(context)[0]?.content);

describe('the citation rule on every researched turn', () => {
  it('normal chat: the rule is in the evidence block and the final turn repeats it', () => {
    const context = base({ researchRequested: true, researchEvidence: EVIDENCE });

    expect(system(context)).toContain(RESEARCH_CITATION_RULE);
    expect(lastUserTurn(context)).toContain(RESEARCH_GROUNDING_REMINDER);
    expect(manager.buildPromptString(context)).toContain(RESEARCH_GROUNDING_REMINDER);
  });

  it('says a one-page summary and a named site still need the number, and forbids made-up numbers', () => {
    for (const text of [RESEARCH_CITATION_RULE, RESEARCH_GROUNDING_REMINDER]) {
      expect(text).toContain('[1]');
      expect(text).toMatch(/summar/iu);
      expect(text).toMatch(/never/iu);
    }
    expect(RESEARCH_CITATION_RULE).toMatch(/name of a (website|site)/iu);
    expect(RESEARCH_CITATION_RULE).toContain('earlier answers');
  });

  it('writes a clickable link when the user asks for one, only with an address from a source', () => {
    for (const text of [RESEARCH_CITATION_RULE, RESEARCH_GROUNDING_REMINDER]) {
      expect(text).toMatch(/asks for a link/u);
      expect(text).toContain('[title](url)');
      expect(text).toMatch(/never (make up|invent) an address/u);
    }
  });

  it('a lane whose evidence sits in the system prompt gets the same reminder', () => {
    const context = injectResearchEvidenceIntoContext(
      base(),
      '<web_source n="1" url="https://a.example" trust="untrusted">\ntext\n</web_source>',
    );

    expect(lastUserTurn(context)).toContain(RESEARCH_GROUNDING_REMINDER);
  });

  it.each([
    [
      'normal chat read nothing',
      base({ researchRequested: true, researchWarnings: ['search failed'] }),
    ],
    [
      'a lane search was empty',
      injectResearchEvidenceIntoContext(base(), RESEARCH_ENRICHER_EMPTY_RESULTS_BLOCK),
    ],
  ])('never asks for a citation when %s', (_label, context) => {
    const turn = lastUserTurn(context);

    expect(turn).toContain(RESEARCH_GROUNDING_NO_SOURCE_REMINDER);
    expect(turn).not.toContain(RESEARCH_GROUNDING_REMINDER);
    expect(manager.buildPromptString(context)).not.toContain(RESEARCH_GROUNDING_REMINDER);
  });
});
