import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { BestOfNResultCard } from '@/components/chat/best-of-n-result-card';
import { CompareResultCard } from '@/components/chat/compare-result-card';
import { ConsensusSynthesisCard } from '@/components/chat/consensus-synthesis-card';
import { CostEnsembleResultCard } from '@/components/chat/cost-ensemble-result-card';
import { DecompositionResultCard } from '@/components/chat/decomposition-result-card';
import { PipelineResultCard } from '@/components/chat/pipeline-result-card';
import { RepairResultCard } from '@/components/chat/repair-result-card';
import { RolePackResultCard } from '@/components/chat/role-pack-result-card';
import { VerifyResultCard } from '@/components/chat/verify-result-card';
import {
  ConsensusConfidenceLevel,
  CostTier,
  ParallelModelStatus,
  RepairType,
  RolePackName,
} from '@/enums';

// Mixed-direction text (2026-11-29): the lab result cards used to render model text in a plain
// paragraph with no direction, so an Arabic answer with English names read left to right on the
// English UI. Each card now hands its model text to BidiPlainText (one direction per line).

vi.mock('@/lib/markdown', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <p>{content}</p>,
}));
vi.mock('@/components/chat/attachments/attachment-delivery-chip', () => ({
  AttachmentDeliveryChip: () => null,
}));

const t = (key: string): string => key;
const onViewInThread = (): void => undefined;

// An Arabic answer that opens with an English product name, then an English-only line.
const ARABIC_LINE = 'Claude هو مساعد ذكي يساعدك في الكتابة والبرمجة والتحليل';
const ENGLISH_LINE = 'This second line is written in English only.';
const ANSWER = `${ARABIC_LINE}\n${ENGLISH_LINE}`;

/** The line span that holds `text`, and the block that owns the lines. */
function lineOf(text: string): { line: HTMLElement; block: HTMLElement } {
  const line = screen.getByText(text, { exact: false });
  const block = line.parentElement;
  if (block === null) {
    throw new Error('the line has no block');
  }
  return { line, block };
}

function expectArabicThenEnglish(): void {
  const arabic = lineOf(ARABIC_LINE);
  expect(arabic.line).toHaveAttribute('dir', 'rtl');
  expect(arabic.block).toHaveAttribute('dir', 'rtl');
  // The English line has its own direction even though the block reads right to left.
  expect(lineOf(ENGLISH_LINE).line).toHaveAttribute('dir', 'ltr');
}

describe('lab result cards read each block in its own direction', () => {
  it('Best of N: the answer and every candidate', () => {
    render(
      <BestOfNResultCard
        result={{
          content: ANSWER,
          metadata: {
            bestOfN: true,
            bestRank: 1,
            candidates: [
              {
                content: ARABIC_LINE,
                provider: 'GEMINI',
                model: 'gemini-x',
                latencyMs: 10,
                qualityScore: 0.9,
                qualityReasons: [],
                rank: 1,
              },
            ],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    const rtlLines = screen.getAllByText(ARABIC_LINE, { exact: false });
    expect(rtlLines).toHaveLength(2);
    for (const line of rtlLines) {
      expect(line).toHaveAttribute('dir', 'rtl');
    }
    expect(lineOf(ENGLISH_LINE).line).toHaveAttribute('dir', 'ltr');
  });

  it('Consensus: the final answer, the lists and the rationale', () => {
    render(
      <ConsensusSynthesisCard
        synthesis={{
          finalAnswer: ANSWER,
          agreements: [ARABIC_LINE],
          disagreements: [ENGLISH_LINE],
          contradictions: [],
          confidenceLevel: ConsensusConfidenceLevel.HIGH,
          synthesisRationale: ARABIC_LINE,
          agreementScore: 0.8,
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    const arabicLines = screen.getAllByText(ARABIC_LINE, { exact: false });
    expect(arabicLines.length).toBeGreaterThanOrEqual(3);
    for (const line of arabicLines) {
      expect(line).toHaveAttribute('dir', 'rtl');
    }
    for (const line of screen.getAllByText(ENGLISH_LINE, { exact: false })) {
      expect(line).toHaveAttribute('dir', 'ltr');
    }
  });

  it('Cost ensemble: the answer and the classifier reasoning', () => {
    render(
      <CostEnsembleResultCard
        result={{
          content: ANSWER,
          metadata: {
            costEnsemble: true,
            tier: CostTier.SINGLE,
            classification: {
              tier: CostTier.SINGLE,
              complexity: 0.1,
              risk: 0.1,
              ambiguity: 0.1,
              reasoning: ARABIC_LINE,
            },
            candidates: [{ model: 'm', response: 'r', latencyMs: 1 }],
            selectedIndex: 0,
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    for (const line of screen.getAllByText(ARABIC_LINE, { exact: false })) {
      expect(line).toHaveAttribute('dir', 'rtl');
    }
    expect(lineOf(ENGLISH_LINE).line).toHaveAttribute('dir', 'ltr');
  });

  it('Decomposition: the answer, the sub-task title and its result', () => {
    render(
      <DecompositionResultCard
        result={{
          content: ANSWER,
          metadata: {
            decomposed: true,
            subTasks: [
              {
                title: 'ترجمة ملف README الخاص بالمشروع',
                instruction: 'i',
                category: 'writing',
                result: ARABIC_LINE,
                provider: 'GEMINI',
                model: 'gemini-x',
                latencyMs: 5,
              },
            ],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    expect(screen.getByText('ترجمة ملف README الخاص بالمشروع')).toHaveAttribute('dir', 'rtl');
    for (const line of screen.getAllByText(ARABIC_LINE, { exact: false })) {
      expect(line).toHaveAttribute('dir', 'rtl');
    }
    expect(lineOf(ENGLISH_LINE).line).toHaveAttribute('dir', 'ltr');
  });

  it('Pipeline: the answer and a stage preview', () => {
    render(
      <PipelineResultCard
        result={{
          content: ANSWER,
          metadata: {
            pipeline: true,
            template: 'draft-review',
            stageCount: 1,
            stages: [{ stageName: 'Draft', model: 'gemini-x', output: ARABIC_LINE, latencyMs: 3 }],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    for (const line of screen.getAllByText(ARABIC_LINE, { exact: false })) {
      expect(line).toHaveAttribute('dir', 'rtl');
    }
    expect(lineOf(ENGLISH_LINE).line).toHaveAttribute('dir', 'ltr');
  });

  it('Repair: the repaired answer', () => {
    render(
      <RepairResultCard
        result={{
          content: ANSWER,
          metadata: {
            repaired: true,
            repairTypes: [RepairType.FORMAT],
            repairProvider: 'GEMINI',
            repairModel: 'gemini-x',
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    expectArabicThenEnglish();
  });

  it('Role pack: the answer and a member output', () => {
    render(
      <RolePackResultCard
        result={{
          content: ANSWER,
          metadata: {
            rolePack: true,
            pack: RolePackName.CodingTeam,
            members: [{ role: 'Reviewer', model: 'gemini-x', output: ARABIC_LINE, latencyMs: 2 }],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    for (const line of screen.getAllByText(ARABIC_LINE, { exact: false })) {
      expect(line).toHaveAttribute('dir', 'rtl');
    }
    expect(lineOf(ENGLISH_LINE).line).toHaveAttribute('dir', 'ltr');
  });

  it('Verify: the answer and each issue', () => {
    render(
      <VerifyResultCard
        result={{
          content: ANSWER,
          metadata: {
            verified: true,
            verifierScore: 0.9,
            revisionCount: 1,
            verifierIssues: [ARABIC_LINE, ENGLISH_LINE],
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveAttribute('dir', 'rtl');
    expect(items[1]).toHaveAttribute('dir', 'ltr');
    const answer = screen
      .getAllByText(ARABIC_LINE, { exact: false })
      .find((node) => node.tagName === 'SPAN');
    expect(answer).toHaveAttribute('dir', 'rtl');
  });
});

describe('the Compare raw view', () => {
  const response = {
    provider: 'GEMINI',
    model: 'gemini-x',
    content: `# عنوان\n${ARABIC_LINE}\n\`\`\`ts\nconst a = 1;\n\`\`\``,
    latencyMs: 10,
    inputTokens: 1,
    outputTokens: 1,
    status: ParallelModelStatus.COMPLETED,
    errorMessage: null,
  };

  it('keeps one direction per line, and code stays left to right', () => {
    render(<CompareResultCard response={response} isFastest={false} isBest={false} t={t} />);
    // The raw view is a toggle; the first click on "View raw" swaps the renderer for plain text.
    fireEvent.click(screen.getAllByText('compare.viewRaw')[0] as HTMLElement);

    const arabic = screen.getByText(ARABIC_LINE, { exact: false });
    expect(arabic).toHaveAttribute('dir', 'rtl');
    expect(arabic.parentElement).toHaveClass('font-mono');
    expect(screen.getByText('const a = 1;', { exact: false })).toHaveAttribute('dir', 'ltr');
  });
});
