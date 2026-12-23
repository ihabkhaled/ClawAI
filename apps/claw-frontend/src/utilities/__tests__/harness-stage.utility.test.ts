import { ROUTER_TRACE_TERMINAL_STAGE_ID } from '@claw/shared-constants';
import { describe, expect, it } from 'vitest';

import { HARNESS_STAGE_RULES } from '@/constants/harness-stage.constants';
import { HarnessStageText } from '@/enums/harness-stage-text.enum';
import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import type { HarnessStageInput } from '@/types/harness-stage.types';
import {
  resolveCurrentStageLabel,
  resolveHarnessActorName,
  resolveHarnessStage,
  resolveShownStage,
} from '@/utilities/harness-stage.utility';

function translator(
  locale: Locale,
): (key: string, params?: Record<string, string | number>) => string {
  const dictionary = getDictionary(locale);
  return (key, params) => resolveTranslation(dictionary, key, params);
}

// Every stage chat-service words in English, as it puts it on the wire (id, label, detail).
const SERVER_STAGES: ReadonlyArray<HarnessStageInput> = [
  {
    id: 'request:accepted',
    label: 'Request accepted',
    detail: 'Claw received your message and is preparing the run.',
  },
  {
    id: 'router:selection',
    label: 'Routing request',
    detail: 'Selecting the best execution path for this message.',
  },
  { id: 'research:evidence', label: 'Gathering evidence', detail: 'Running web research steps.' },
  {
    id: 'research:evidence',
    label: 'Evidence ready',
    detail: 'Collected 6 evidence items using web_search, web_fetch. Pages read via official_api.',
  },
  {
    id: 'research:research_started',
    label: 'Starting research',
    detail: 'Running a web search to gather evidence for this run.',
  },
  {
    id: 'research:research_sources_found',
    label: 'Search results found',
    detail: 'Selecting sources to fetch for deeper context.',
  },
  {
    id: 'research:research_fetching',
    label: 'Fetching source',
    detail: 'Reading a candidate source to extract supporting text.',
  },
  {
    id: 'research:research_completed',
    label: 'Research complete',
    detail: 'Evidence is ready and will be included in the prompt.',
  },
  {
    id: 'research:research_failed',
    label: 'Research failed',
    detail: 'The research step could not complete; continuing without evidence.',
  },
  {
    id: 'research:crawl_started',
    label: 'Research update',
    detail: 'Starting crawl of https://example.com',
  },
  {
    id: 'research:crawl_discovering',
    label: 'Research update',
    detail: 'Discovered 12 sitemap URL(s)',
  },
  {
    id: 'research:crawl_reading_page',
    label: 'Research update',
    detail: 'Fetched https://example.com/a',
  },
  {
    id: 'research:crawl_completed',
    label: 'Research update',
    detail: 'Crawl complete: 9 page(s) fetched',
  },
  {
    id: 'research:continuation',
    label: 'Searching',
    detail: 'The model asked to search; the answer follows.',
  },
  { id: 'response:complete', label: 'Response complete', detail: 'The final answer is ready.' },
  {
    id: 'fallback:1',
    label: 'Fallback in progress',
    detail: 'Switching from OPENAI/gpt-5 to ANTHROPIC/claude-sonnet.',
  },
  {
    id: 'model:OPENAI:gpt-5:selected',
    label: 'Model selected',
    detail: 'OPENAI/gpt-5 is preparing the response.',
  },
  {
    id: 'judge:gpt-5',
    label: 'Verifying answer',
    detail: 'Critiquing with a/b, then checking with gpt-5.',
  },
  { id: 'response:error', label: 'Response failed', detail: 'boom' },
  {
    id: 'model:OLLAMA:llama3:8b:streaming',
    label: 'Composing answer',
    detail: 'OLLAMA/llama3:8b is generating the final reply.',
  },
  {
    id: 'model-progress:understanding',
    label: 'Understanding your request',
    detail: 'Reading the prompt and identifying the task type.',
  },
  {
    id: 'model-progress:context',
    label: 'Checking available context',
    detail: 'Looking at recent messages and attached context that may help the answer.',
  },
  {
    id: 'model-progress:answer',
    label: 'Preparing the final answer',
    detail: 'OPENAI/gpt-5 is composing a safe response.',
  },
  {
    id: 'model-progress:waiting:3',
    label: 'Still working',
    detail: 'The model is taking a little longer, but the request is still active.',
  },
  {
    id: 'payg:clamped',
    label: 'Answer shortened to fit your credit',
    detail:
      'There was not enough pay-as-you-go credit for a full-length answer, so the reply was capped. Add credit for the complete response.',
  },
  {
    id: 'ollama-tool:web_search:started',
    label: 'Searching the web',
    detail: 'Query: best laptops',
  },
  {
    id: 'ollama-tool:web_search:completed',
    label: 'Web search complete',
    detail: 'Query: best laptops',
  },
  {
    id: 'ollama-tool:web_fetch:started',
    label: 'Fetching https://example.com',
    detail: 'URL: https://example.com',
  },
  { id: 'ollama-tool:web_fetch:started', label: 'Fetching page' },
  {
    id: 'ollama-tool:web_fetch:completed',
    label: 'Page fetched',
    detail: 'URL: https://example.com',
  },
  { id: 'ollama-tool:calc:started', label: 'Running tool calc' },
  { id: 'ollama-tool:calc:completed', label: 'Tool calc complete' },
  {
    id: 'ollama-tool:cap-reached',
    label: 'Research budget reached',
    detail: 'Synthesizing a final answer from the evidence already gathered (cap: 8 turns / 120s).',
  },
  {
    id: 'response_streaming:Parallel compare',
    label: 'Launching comparison',
    detail: '3 models are being executed in parallel.',
  },
  {
    id: 'response_streaming:Pipeline workflow',
    label: 'Preparing pipeline',
    detail: 'Resolving the pipeline stages for this request.',
  },
  {
    id: 'response_streaming:Pipeline workflow',
    label: 'Running pipeline',
    detail: '4 stages are executing in order.',
  },
  {
    id: 'response_streaming:Task decomposition',
    label: 'Decomposing task',
    detail: 'Breaking the request into up to 5 sub-tasks.',
  },
  {
    id: 'response_streaming:Task decomposition',
    label: 'Executing sub-tasks',
    detail: '3 sub-tasks are running in parallel.',
  },
  { id: 'file-turn:reading', label: 'Reading your file', detail: '' },
  { id: 'file-turn:making', label: 'Making the file', detail: '' },
  { id: 'file-turn:checking', label: 'Checking the result', detail: '' },
  {
    id: 'repair:draft',
    label: 'Generating draft',
    detail: 'Analyzing original answer for 2 repair type(s)',
  },
  { id: 'repair:critique', label: 'Draft critique', detail: 'Repair types: FACTUAL, STYLE' },
  { id: 'repair:applied', label: 'Repair applied', detail: 'OPENAI/gpt-5' },
  { id: 'repair:complete', label: 'Complete' },
  { id: 'repair:error', label: 'Repair failed', detail: 'boom' },
  { id: 'best-of-n:sample:2', label: 'Sampling 2/4', detail: 'gpt-5 — quality 0.82' },
  { id: 'best-of-n:scoring', label: 'Scoring', detail: '4 candidates scored on quality' },
  { id: 'best-of-n:scoring', label: 'Scoring', detail: 'Top score 0.91' },
  { id: 'best-of-n:winner', label: 'Selecting winner', detail: 'gpt-5 — rank 1 of 4' },
  { id: 'best-of-n:complete', label: 'Complete' },
  { id: 'best-of-n:error', label: 'Best-of-N failed', detail: 'boom' },
  { id: 'consensus:dispatch', label: 'Dispatching candidates', detail: '3 models in parallel' },
  { id: 'consensus:dispatch', label: 'Dispatching candidates', detail: '2/3 returned' },
  { id: 'consensus:candidate:1', label: 'Candidate 1/3 dispatched', detail: 'OPENAI/gpt-5' },
  {
    id: 'consensus:candidate:1',
    label: 'Candidate 1/3 returned',
    detail: 'OPENAI/gpt-5 — timeout',
  },
  {
    id: 'consensus:judge',
    label: 'Judge dispatched',
    detail: 'Synthesizing consensus from candidates',
  },
  { id: 'consensus:judge', label: 'Judge returned', detail: 'Agreement score 0.77' },
  { id: 'consensus:complete', label: 'Complete' },
  { id: 'consensus:error', label: 'Consensus failed', detail: 'boom' },
  {
    id: 'cost-ensemble:classify',
    label: 'Classifying task',
    detail: 'Scoring complexity, risk, ambiguity',
  },
  {
    id: 'cost-ensemble:classify',
    label: 'Classifying task',
    detail: 'Tier: HIGH (complexity 0.80)',
  },
  { id: 'cost-ensemble:select', label: 'Cost selection', detail: 'Picking best of 3 candidate(s)' },
  { id: 'cost-ensemble:select', label: 'Cost selection', detail: 'Selected candidate 2' },
  { id: 'cost-ensemble:provider:1', label: 'Provider 1/3 dispatched', detail: 'gpt-5' },
  { id: 'cost-ensemble:provider:1', label: 'Provider 1/3 returned', detail: 'gpt-5 — 1200ms' },
  { id: 'cost-ensemble:complete', label: 'Complete' },
  { id: 'cost-ensemble:error', label: 'Cost ensemble failed', detail: 'boom' },
  { id: 'escalation:tier:2', label: 'Tier 2/3 dispatched', detail: 'OPENAI/gpt-5' },
  { id: 'escalation:tier:2', label: 'Tier 2/3 returned', detail: 'OPENAI/gpt-5 — quality 0.40' },
  {
    id: 'escalation:escalate:2',
    label: 'Escalating',
    detail: 'Tier 2 below threshold; escalating to tier 3',
  },
  { id: 'escalation:complete', label: 'Complete', detail: 'Resolved at tier 3/3 (OPENAI/gpt-5)' },
  { id: 'escalation:error', label: 'Escalation failed', detail: 'boom' },
  { id: 'critiquing:gpt-5', label: 'Critiquing the draft', detail: 'gpt-5' },
  { id: 'judging:gpt-5', label: 'Judging the response', detail: 'gpt-5' },
  { id: 'compare-judge:gpt-5', label: 'Ranking the answers side by side', detail: 'gpt-5' },
  { id: 'pipeline:step:1', label: 'Step 1/3: research', detail: 'gpt-5 — 900ms' },
  { id: 'pipeline:complete', label: 'Complete', detail: '3 stages produced final output' },
  { id: 'pipeline:error', label: 'Pipeline failed', detail: 'boom' },
  { id: 'role-pack:role:analyst', label: 'Role analyst dispatched', detail: 'gpt-5' },
  { id: 'role-pack:role:analyst', label: 'Role analyst returned', detail: 'gpt-5 — 900ms' },
  {
    id: 'role-pack:aggregate',
    label: 'Aggregating',
    detail: 'Selecting best output from 3 role(s)',
  },
  { id: 'role-pack:complete', label: 'Complete' },
  { id: 'role-pack:error', label: 'Role pack failed', detail: 'boom' },
  { id: 'decompose:plan', label: 'Decomposing prompt', detail: 'Planning up to 5 sub-tasks' },
  { id: 'decompose:plan', label: 'Decomposing prompt', detail: '4 sub-tasks planned' },
  { id: 'decompose:subtask:1', label: 'Sub-task 1/4', detail: 'Collect prices' },
  {
    id: 'decompose:aggregate',
    label: 'Aggregating',
    detail: 'Merging sub-task results into a final answer',
  },
  { id: 'decompose:aggregate', label: 'Aggregating', detail: '4 sub-tasks merged' },
  { id: 'decompose:complete', label: 'Complete' },
  { id: 'decompose:error', label: 'Decomposition failed', detail: 'boom' },
  { id: 'verifier:draft', label: 'Generating', detail: 'OPENAI/gpt-5' },
  { id: 'verifier:draft', label: 'Generating', detail: 'Draft ready (812 chars)' },
  {
    id: 'verifier:check:0',
    label: 'Verifier judging',
    detail: 'Scoring factuality / completeness / safety / formatting',
  },
  { id: 'verifier:check:0', label: 'Verifier judging', detail: 'Score 0.88' },
  { id: 'verifier:revise:1', label: 'Revising (round 1)', detail: 'Applying 2 suggestion(s)' },
  { id: 'verifier:complete', label: 'Complete' },
  { id: 'verifier:error', label: 'Verifier failed', detail: 'boom' },
];

const FOREIGN_LOCALES = Object.values(Locale).filter((locale) => locale !== Locale.EN);

describe('resolveHarnessStage', () => {
  it.each(SERVER_STAGES.map((stage) => [`${stage.id} / ${stage.label}`, stage] as const))(
    'words %s in every language, with no placeholder left open',
    (_name, stage) => {
      for (const locale of Object.values(Locale)) {
        const resolved = resolveHarnessStage(stage, translator(locale));
        expect(resolved.label, `${locale} label`).not.toBeNull();
        expect(resolved.label, locale).not.toMatch(/\{\w+\}/u);
        expect(resolved.detail ?? '', locale).not.toMatch(/\{\w+\}/u);
        expect(resolved.label, locale).not.toMatch(/^harnessStage\./u);
        expect(resolved.detail ?? '', locale).not.toMatch(/^harnessStage\./u);
      }
    },
  );

  it.each(SERVER_STAGES.map((stage) => [`${stage.id} / ${stage.label}`, stage] as const))(
    "%s is not shown as the server's English in another language",
    (_name, stage) => {
      for (const locale of FOREIGN_LOCALES) {
        const resolved = resolveHarnessStage(stage, translator(locale));
        expect(resolved.label, locale).not.toBe(stage.label);
      }
    },
  );

  it('words a stage in Arabic and Chinese from the dictionary, with the counts and names as data', () => {
    const stage: HarnessStageInput = {
      id: 'consensus:candidate:2',
      label: 'Candidate 2/3 dispatched',
      detail: 'OPENAI/gpt-5',
    };
    const ar = resolveHarnessStage(stage, translator(Locale.AR));
    const zh = resolveHarnessStage(stage, translator(Locale.ZH));
    expect(ar.label).toBe(
      getDictionary(Locale.AR)
        .harnessStage.candidateDispatchedLabel.replace('{index}', '2')
        .replace('{total}', '3'),
    );
    expect(zh.label).toBe(
      getDictionary(Locale.ZH)
        .harnessStage.candidateDispatchedLabel.replace('{index}', '2')
        .replace('{total}', '3'),
    );
    expect(ar.label).toMatch(/[\u0600-\u06FF]/u);
    expect(zh.label).toMatch(/[\u4E00-\u9FFF]/u);
    // A model name is data, not words: it stays as it came.
    expect(ar.detail).toBe('OPENAI/gpt-5');
  });

  it('puts a model and the counts inside the translated sentence', () => {
    const resolved = resolveHarnessStage(
      {
        id: 'model:OPENAI:gpt-5:selected',
        label: 'Model selected',
        detail: 'OPENAI/gpt-5 is preparing the response.',
      },
      translator(Locale.DE),
    );
    expect(resolved.detail).toBe(
      getDictionary(Locale.DE).harnessStage.modelSelectedDetail.replace('{model}', 'OPENAI/gpt-5'),
    );
    expect(resolved.detail).toContain('OPENAI/gpt-5');
  });

  it('joins the three sentences of the evidence summary and drops the ones the server did not send', () => {
    const t = translator(Locale.EN);
    const full = resolveHarnessStage(
      {
        id: 'research:evidence',
        label: 'Evidence ready',
        detail: 'Collected 6 evidence items using web_search. Pages read via official_api.',
      },
      t,
    );
    expect(full.detail).toBe(
      'Evidence items collected: 6. Tools used: web_search. Pages read via: official_api.',
    );
    const plain = resolveHarnessStage(
      {
        id: 'research:evidence',
        label: 'Evidence ready',
        detail: 'Collected 0 evidence items using research tools.',
      },
      t,
    );
    expect(plain.detail).toBe('Evidence items collected: 0.');
    const pagesOnly = resolveHarnessStage(
      {
        id: 'research:evidence',
        label: 'Evidence ready',
        detail: 'Collected 2 evidence items using research tools. Pages read via http_plain.',
      },
      t,
    );
    expect(pagesOnly.detail).toBe('Evidence items collected: 2. Pages read via: http_plain.');
  });

  it('tells apart two stages that share one id by the server words', () => {
    const t = translator(Locale.EN);
    const dispatched = resolveHarnessStage({ id: 'consensus:judge', label: 'Judge dispatched' }, t);
    const returned = resolveHarnessStage({ id: 'consensus:judge', label: 'Judge returned' }, t);
    expect(dispatched.label).toBe('Judge dispatched');
    expect(returned.label).toBe('Judge returned');
  });

  it('keeps the server text for an id it does not know', () => {
    const stage: HarnessStageInput = {
      id: 'brand-new:stage',
      label: 'Something new',
      detail: 'A new sentence',
    };
    const resolved = resolveHarnessStage(stage, translator(Locale.AR));
    expect(resolved.label).toBeNull();
    expect(resolved.detail).toBe('A new sentence');
    expect(resolveShownStage(stage, translator(Locale.AR))).toEqual({
      label: 'Something new',
      detail: 'A new sentence',
      actorName: undefined,
    });
  });

  it('keeps the server text when a known id carries words it does not know (a reworded server)', () => {
    const shown = resolveShownStage(
      { id: 'consensus:judge', label: 'Judge was woken up' },
      translator(Locale.ZH),
    );
    expect(shown.label).toBe('Judge was woken up');
  });

  it('keeps a detail it has no sentence for (a model name, an error from the server)', () => {
    const shown = resolveShownStage(
      { id: 'consensus:complete', label: 'Complete', detail: 'something unexpected' },
      translator(Locale.FR),
    );
    expect(shown.detail).toBe('something unexpected');
  });

  it('leaves the empty detail of a file step empty', () => {
    const shown = resolveShownStage(
      { id: 'file-turn:making', label: 'Making the file', detail: '' },
      translator(Locale.ZH),
    );
    expect(shown.detail).toBe('');
  });

  it('shows the three file steps in the words the server itself uses for each language', () => {
    expect(
      resolveShownStage(
        { id: 'file-turn:reading', label: 'Reading your file' },
        translator(Locale.AR),
      ).label,
    ).toBe('قراءة ملفك');
    expect(
      resolveShownStage(
        { id: 'file-turn:checking', label: 'Checking the result' },
        translator(Locale.ZH),
      ).label,
    ).toBe('正在检查结果');
  });

  it('still words the router trace stages through the router trace dictionary', () => {
    const t = translator(Locale.ZH);
    const shown = resolveShownStage(
      { id: 'router-trace:router.requested', label: 'Analyzing request' },
      t,
    );
    expect(shown.label).toBe(getDictionary(Locale.ZH).routerTrace.analyzing);
  });

  it('shows the model selected frame of the router as "Model selected", the legacy active frame as "Routing request"', () => {
    const t = translator(Locale.EN);
    expect(resolveShownStage({ id: 'router:selection', label: 'Routing request' }, t).label).toBe(
      'Routing request',
    );
    expect(resolveShownStage({ id: 'router:selection', label: 'Model selected' }, t).label).toBe(
      'Model selected',
    );
  });
});

describe('resolveHarnessActorName', () => {
  it('words the platform parts that act and keeps a model or the product name as it is', () => {
    const ar = translator(Locale.AR);
    expect(resolveHarnessActorName('Research workflow', ar)).toBe(
      getDictionary(Locale.AR).harnessStage.actorResearchWorkflow,
    );
    expect(resolveHarnessActorName('Claw', ar)).toBe('Claw');
    expect(resolveHarnessActorName('OPENAI / gpt-5', ar)).toBe('OPENAI / gpt-5');
    expect(resolveHarnessActorName(undefined, ar)).toBeUndefined();
  });

  it('does not read a name off the prototype', () => {
    expect(resolveHarnessActorName('constructor', translator(Locale.EN))).toBe('constructor');
  });
});

describe('resolveCurrentStageLabel', () => {
  const stages = [
    { id: 'request:accepted', label: 'Request accepted' },
    { id: 'research:evidence', label: 'Evidence ready' },
  ];

  it('words the headline of the panel like the line it comes from', () => {
    expect(resolveCurrentStageLabel(stages, 'Evidence ready', translator(Locale.ZH))).toBe(
      getDictionary(Locale.ZH).harnessStage.evidenceReadyLabel,
    );
  });

  it('keeps a headline no stage matches', () => {
    expect(resolveCurrentStageLabel(stages, 'Unknown', translator(Locale.ZH))).toBe('Unknown');
    expect(resolveCurrentStageLabel(undefined, 'Unknown', translator(Locale.ZH))).toBe('Unknown');
  });
});

describe('the server ids the rules are written for', () => {
  it("holds the router's terminal stage id", () => {
    const rule = HARNESS_STAGE_RULES.find(
      (candidate) => candidate.labelKey === HarnessStageText.RoutingLabel,
    );
    expect(rule?.id?.test(ROUTER_TRACE_TERMINAL_STAGE_ID)).toBe(true);
  });
});
