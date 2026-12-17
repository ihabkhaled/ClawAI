// The chat side of the fake API: one thread whose messages carry every Deep research card (a running job, a finished
// report, an AUTO suggestion), and the preflight the dropdown and the gate dialog read.
type Row = Record<string, unknown>;
export type Answer = { status: number; payload: unknown };

const NOW = '2026-12-17T09:00:00.000Z';
const THREAD: Row = {
  id: 'thread-1', userId: 'user-normal', title: 'Solar panel recycling', routingMode: 'AUTO', lastProvider: null, lastModel: null,
  preferredProvider: null, preferredModel: null, contextPackIds: [], isPinned: false, isArchived: false, systemPrompt: null,
  temperature: null, maxTokens: null, judgeEnabled: false, judgeModel: null, criticEnabled: false, criticModel: null,
  qualityThreshold: null, maxReRouteAttempts: null, useMemory: false, useContext: false, createdAt: NOW, updatedAt: NOW,
  _count: { messages: 5 },
};

function message(id: string, role: string, content: string, metadata: Row | null): Row {
  return {
    id, threadId: 'thread-1', role, content, provider: role === 'ASSISTANT' ? 'fake' : null, model: role === 'ASSISTANT' ? 'fake-model' : null,
    routingMode: null, routerModel: null, usedFallback: false, inputTokens: null, outputTokens: null, feedback: null, latencyMs: null,
    metadata, createdAt: NOW,
  };
}

const MESSAGES: Row[] = [
  message('m1', 'USER', 'How is solar panel glass recycled?', null),
  message('m2', 'ASSISTANT', '', { type: 'deep_research', deepResearch: { jobId: 'job-2', state: 'RESEARCHING' } }),
  message('m3', 'USER', 'And lithium supply in 2027?', null),
  message('m4', 'ASSISTANT', '# Findings\n\nPanels are recycled in three steps.', { type: 'deep_research', deepResearch: { jobId: 'job-1', state: 'DONE' } }),
  message('m5', 'ASSISTANT', 'Short answer first. This looks like a question for a longer, cited report.', { deepResearchSuggestion: { suggested: true } }),
];

export type ChatScenario = {
  /** Warnings the preflight answers with; empty = the model can write the report. */
  preflightWarnings: string[];
  /** Whether the allowance covers the job. */
  preflightFits: boolean;
};

export function handleChat(method: string, path: string, scenario: ChatScenario): Answer | null {
  if (path === '/chat-messages' && method === 'POST') return { status: 201, payload: message('m7', 'ASSISTANT', '', { type: 'deep_research', deepResearch: { jobId: 'job-2', state: 'RESEARCHING' } }) };
  if (path === '/chat-threads' && method === 'GET') return { status: 200, payload: { data: [THREAD], meta: { total: 1, page: 1, limit: 20, totalPages: 1 } } };
  if (path === '/chat-threads' && method === 'POST') return { status: 201, payload: THREAD };
  if (path === '/chat-threads/thread-1') return { status: 200, payload: THREAD };
  if (path === '/chat-messages/thread/thread-1') return { status: 200, payload: { data: [...MESSAGES].reverse(), meta: { total: MESSAGES.length, limit: 50, nextBefore: null } } };
  if (path === '/connectors/available-models') {
    const model = (id: string, provider: string, name: string): Row => ({
      id, connectorId: `conn-${provider}`, provider, providerDisplayName: provider, modelKey: name, displayName: name, lifecycle: 'ACTIVE',
      supportsStreaming: true, supportsTools: true, supportsVision: false, supportsAudio: false, maxContextTokens: 128000,
    });
    return { status: 200, payload: [model('mod-1', 'fake', 'fake-model'), model('mod-2', 'fake', 'fake-small')] };
  }
  if (/^\/deep-research\/messages\/[^/]+\/summary$/u.test(path)) return { status: 200, payload: message('m6', 'ASSISTANT', 'A short summary of the report.', null) };
  if (path === '/deep-research/preflight') {
    return { status: 200, payload: { provider: 'fake', model: 'fake-model', contextWindowTokens: 32000, maxOutputTokens: 4000, warnings: scenario.preflightWarnings, estimatedTokens: 20000, remainingTokens: scenario.preflightFits ? 400000 : 1000, fits: scenario.preflightFits } };
  }
  if (path === '/deep-research/surfaces/preflight') {
    return { status: 200, payload: { models: [], estimatedTokens: 20000, remainingTokens: 400000, fits: true } };
  }
  return null;
}
