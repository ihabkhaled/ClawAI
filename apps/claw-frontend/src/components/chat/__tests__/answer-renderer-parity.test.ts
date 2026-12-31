import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// One shared answer renderer for every chat surface (rules/59). A surface that draws answer text with
// its own markdown or plain-text element shows no tables, no citations and no media, which is how nine
// lab cards showed raw pipes. This reads the sources: a new surface is added to the lists below.
const SRC = resolve(__dirname, '../../..');
const CHAT = join(SRC, 'components/chat');

/** Surfaces that show a stored answer, with its files, media and sources. */
const FULL_ANSWER_SURFACES = [
  'message-bubble.tsx',
  'compare-result-card.tsx',
  'best-of-n-result-card.tsx',
  'consensus-synthesis-card.tsx',
  'cost-ensemble-result-card.tsx',
  'decomposition-result-card.tsx',
  'escalation-result-card.tsx',
  'pipeline-result-card.tsx',
  'repair-result-card.tsx',
  'role-pack-result-card.tsx',
  'verify-result-card.tsx',
];

/** Surfaces that show model text only: sub-answers, reviews, the dialog, interim and live text. */
const TEXT_SURFACES = [
  'candidate-card.tsx',
  'sub-task-result-card.tsx',
  'pipeline-stage-item.tsx',
  'role-pack-member-card.tsx',
  'judge-referee-details.tsx',
  'judge-review-critic-section.tsx',
  'answer-expand-dialog.tsx',
  'answer-segments.tsx',
  'parallel-response-card.tsx',
  'stream/stream-live-answer.tsx',
];

/** Screens that are not chat answers and may draw markdown themselves. */
const MARKDOWN_OUTSIDE_CHAT = [
  'components/admin/feedback/admin-feedback-detail-dialog.tsx',
  'components/chat/thread-context-inspector-body.tsx',
  'components/feedback/feedback-markdown-editor.tsx',
  'components/memory/memory-card.tsx',
  'components/research/deep/deep-research-report-panel.tsx',
  'components/routing/decision-detail-sections.tsx',
  'components/routing/decision-semantic-section.tsx',
  'components/routing/routing-playground-semantic-result.tsx',
];

const RENDERER = 'components/chat/answer-body/answer-text.tsx';
const MARKDOWN_IMPORT = /from '@\/lib\/markdown(?:\/markdown-renderer)?'/;
const RAW_ANSWER_TEXT =
  /<BidiPlainText[^>]*?content=\{(?:result\.content|response\.content|synthesis\.finalAnswer|candidate\.content|member\.output|subTask\.result|stage\.output|outputPreview|segment\.text)\}/s;

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFiles(path);
    }
    return entry.name.endsWith('.tsx') ? [path] : [];
  });
}

describe('every chat surface draws its answer through the shared body (rules/59)', () => {
  it.each(FULL_ANSWER_SURFACES)('%s uses AnswerBody', (file) => {
    expect(read(join(CHAT, file))).toContain("from '@/components/chat/answer-body/answer-body'");
  });

  it.each(FULL_ANSWER_SURFACES)('%s names its stored message, so it gets picture cards', (file) => {
    expect(read(join(CHAT, file))).toMatch(/<AnswerBody[^>]*?\smessage=\{/s);
  });

  it('every lab poll hands its stored message to the card', () => {
    const hooks = join(SRC, 'hooks/chat');
    const polls = readdirSync(hooks).filter((name) => /^use-.+-poll\.ts$/.test(name));
    const building = polls.filter((name) =>
      read(join(hooks, name)).includes('content: found.content'),
    );
    expect(building).toHaveLength(9);
    expect(building.filter((name) => !read(join(hooks, name)).includes('message: found'))).toEqual(
      [],
    );
  });

  it.each(TEXT_SURFACES)('%s uses AnswerText', (file) => {
    expect(read(join(CHAT, file))).toContain("from '@/components/chat/answer-body/answer-text'");
  });

  it('lets no chat surface import the markdown renderer itself', () => {
    const importers = sourceFiles(SRC)
      .filter((path) => MARKDOWN_IMPORT.test(read(path)))
      .map((path) => relative(SRC, path).replaceAll('\\', '/'))
      .filter((path) => !MARKDOWN_OUTSIDE_CHAT.includes(path));
    expect(importers).toEqual([RENDERER]);
  });

  it('sends no answer field to the plain-text element', () => {
    const offenders = [...FULL_ANSWER_SURFACES, ...TEXT_SURFACES].filter((file) =>
      RAW_ANSWER_TEXT.test(read(join(CHAT, file))),
    );
    expect(offenders).toEqual([]);
  });

  it('knows every result card, so a new one is added to the lists above', () => {
    const cards = readdirSync(CHAT).filter((name) => name.endsWith('-result-card.tsx'));
    const known = new Set([...FULL_ANSWER_SURFACES, ...TEXT_SURFACES]);
    const unknown = cards.filter((name) => !known.has(name));
    expect(unknown).toEqual([]);
  });
});
