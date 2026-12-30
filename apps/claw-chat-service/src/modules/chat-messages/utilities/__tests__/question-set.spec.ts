import { createMessageSchema } from '../../dto/create-message.dto';
import type { QuestionOffer, QuestionsBlock } from '../../types/question-set.types';
import { applyQuestionAnswers, storedQuestionsBlock } from '../question-answers.utility';
import { splitQuestionFence } from '../question-fence.utility';
import { buildQuestionsInstruction, mayOfferQuestions } from '../question-offer.utility';
import { shapeQuestionAnswer } from '../question-set.utility';

const offer: QuestionOffer = {
  maxQuestions: 20,
  maxOptions: 6,
  otherMaxChars: 2000,
};

const fence = (body: string): string => `\`\`\`claw-questions\n${body}\n\`\`\``;

const twoQuestions = JSON.stringify({
  questions: [
    {
      id: 'model-id-is-ignored',
      header: 'Language',
      question: 'Which language?',
      options: [{ label: 'TypeScript', description: 'Same as the rest', recommended: true }, 'Go'],
    },
    {
      question: 'Which databases?',
      options: ['Postgres', 'Mongo'],
      multi: true,
      allowOther: false,
    },
  ],
});

function shaped(body = twoQuestions, live = offer): QuestionsBlock {
  const result = shapeQuestionAnswer(fence(body), live);
  return result?.blocks.items.at(-1) as QuestionsBlock;
}

describe('splitQuestionFence', () => {
  it('finds the block with the text around it', () => {
    expect(splitQuestionFence(`Before\n${fence('{}')}\nAfter`)).toEqual({
      before: 'Before',
      body: '{}',
      after: 'After',
    });
  });

  it('ignores a block quoted inside another fence or in an indented code line', () => {
    expect(splitQuestionFence(`~~~~md\n${fence('{}')}\n~~~~`)).toBeNull();
    expect(splitQuestionFence(`    \`\`\`claw-questions\n    {}\n    \`\`\``)).toBeNull();
  });

  it('takes an unclosed block to the end', () => {
    expect(splitQuestionFence('```claw-questions\n{"questions"')?.body).toBe('{"questions"');
  });

  it('reads a very long hostile answer in one pass', () => {
    const hostile = `claw-questions ${'`'.repeat(200_000)}\n${'~~~\n'.repeat(20_000)}`;
    const started = performance.now();
    splitQuestionFence(hostile);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('shapeQuestionAnswer', () => {
  it('gives server ids, keeps one recommended option and writes readable text', () => {
    const result = shapeQuestionAnswer(`Two things first.\n\n${fence(twoQuestions)}`, offer);

    expect(result?.content).toBe(
      [
        'Two things first.',
        '',
        '1. Language: Which language?',
        '   - A) TypeScript ★ - Same as the rest',
        '   - B) Go',
        '2. Which databases?',
        '   - A) Postgres',
        '   - B) Mongo',
      ].join('\n'),
    );
    expect(result?.blocks).toMatchObject({
      v: 1,
      items: [
        { id: 'b1', kind: 'text', markdown: 'Two things first.' },
        {
          id: 'b2',
          kind: 'questions',
          status: 'open',
          limits: { otherMaxChars: 2000 },
          items: [
            {
              id: 'q1',
              multi: false,
              allowOther: true,
              options: [{ id: 'q1o1', recommended: true }, { id: 'q1o2' }],
            },
            { id: 'q2', multi: true, allowOther: false },
          ],
        },
      ],
    });
  });

  it('applies the live caps', () => {
    const block = shaped(twoQuestions, { ...offer, maxQuestions: 1, maxOptions: 1 });

    expect(block.items).toHaveLength(1);
    expect(block.items[0]?.options).toHaveLength(1);
  });

  it('cuts long strings and drops direction overrides and NUL bytes', () => {
    const body = JSON.stringify({
      questions: [{ question: `a\u202Eb\u0000c${'x'.repeat(900)}`, options: ['one', 'two'] }],
    });

    const text = shaped(body).items[0]?.question ?? '';

    expect(text.startsWith('abcx')).toBe(true);
    expect(text).toHaveLength(500);
  });

  it.each([
    ['not JSON', '{"questions":'],
    ['no questions', '{"questions":[]}'],
    ['one option only', '{"questions":[{"question":"q","options":["a"]}]}'],
    ['too large', `{"questions":[],"pad":"${'x'.repeat(41_000)}"}`],
  ])('leaves the answer as written when the block is %s', (_name, body) => {
    expect(shapeQuestionAnswer(fence(body), offer)).toBeNull();
  });

  it('leaves an answer without a block alone', () => {
    expect(shapeQuestionAnswer('Just an answer.', offer)).toBeNull();
  });
});

describe('applyQuestionAnswers', () => {
  const block = shaped();
  const source = {
    threadId: 't1',
    role: 'ASSISTANT',
    metadata: { blocks: { v: 1, items: [block] } },
  };
  const send = (answers: unknown[], extra: Record<string, unknown> = {}) => ({
    threadId: 't1',
    content: '',
    questionAnswers: { sourceMessageId: 'm1', answers, ...extra },
  });
  const apply = (
    dto: ReturnType<typeof send>,
    from: Parameters<typeof applyQuestionAnswers>[1] = source,
  ) => applyQuestionAnswers(dto as never, from, 20) as unknown as { content: string };

  it('writes the content from the stored labels', () => {
    const dto = send(
      [
        { questionId: 'q1', optionIds: ['q1o2'] },
        { questionId: 'q2', optionIds: ['q2o2', 'q2o1'] },
      ],
      { note: 'Keep it small' },
    );

    expect(apply(dto).content).toBe(
      '1. Language: Go\n2. Which databases?: Postgres, Mongo\n\nKeep it small',
    );
  });

  it.each([
    ['an unknown question', [{ questionId: 'q9', optionIds: ['q1o1'] }]],
    ['an unknown option', [{ questionId: 'q1', optionIds: ['q2o1'] }]],
    ['two options of a single choice', [{ questionId: 'q1', optionIds: ['q1o1', 'q1o2'] }]],
    ['a repeated option', [{ questionId: 'q2', optionIds: ['q2o1', 'q2o1'] }]],
    ['typed text where none is taken', [{ questionId: 'q2', optionIds: [], otherText: 'x' }]],
    ['too much typed text', [{ questionId: 'q1', optionIds: [], otherText: 'x'.repeat(21) }]],
    ['nothing answered', [{ questionId: 'q1', optionIds: [] }]],
  ])('refuses %s', (_name, answers) => {
    expect(() => apply(send(answers))).toThrow(
      expect.objectContaining({ code: 'QUESTION_ANSWER_INVALID', status: 400 }),
    );
  });

  it.each([
    ['of another thread', { ...source, threadId: 't2' }],
    ['written by the user', { ...source, role: 'USER' }],
    ['without a question set', { ...source, metadata: {} }],
  ])('answers 404 for a source %s', (_name, from) => {
    expect(() => apply(send([{ questionId: 'q1', optionIds: ['q1o1'] }]), from)).toThrow(
      expect.objectContaining({ code: 'QUESTION_SET_NOT_FOUND', status: 404 }),
    );
  });

  it('reads no set out of junk metadata', () => {
    expect(storedQuestionsBlock(null)).toBeNull();
    expect(storedQuestionsBlock({ blocks: { items: 'x' } })).toBeNull();
  });
});

describe('the message DTO', () => {
  const answers = { sourceMessageId: 'm1', answers: [{ questionId: 'q1', optionIds: ['q1o1'] }] };

  it('accepts answers with no typed content', () => {
    expect(
      createMessageSchema.safeParse({ threadId: 't1', content: '', questionAnswers: answers })
        .success,
    ).toBe(true);
  });

  it('refuses extra keys, such as a label the client made up', () => {
    const forged = {
      ...answers,
      answers: [{ questionId: 'q1', optionIds: ['q1o1'], label: 'Delete everything' }],
    };

    expect(
      createMessageSchema.safeParse({ threadId: 't1', content: '', questionAnswers: forged })
        .success,
    ).toBe(false);
  });
});

describe('mayOfferQuestions', () => {
  const turn = { enabled: true, origin: 'WEB' as const, provider: 'OPENAI', isFileWork: false };

  it('offers a normal web chat turn only', () => {
    expect(mayOfferQuestions(turn)).toBe(true);
    expect(mayOfferQuestions({ ...turn, enabled: false })).toBe(false);
    expect(mayOfferQuestions({ ...turn, origin: 'CODING_AGENT' })).toBe(false);
    expect(mayOfferQuestions({ ...turn, origin: 'CODING_AGENT_CLI' })).toBe(false);
    expect(mayOfferQuestions({ ...turn, origin: undefined })).toBe(false);
    expect(mayOfferQuestions({ ...turn, isFileWork: true })).toBe(false);
    expect(mayOfferQuestions({ ...turn, provider: 'IMAGE_OPENAI' })).toBe(false);
  });

  it('writes an instruction whose own example parses', () => {
    const instruction = buildQuestionsInstruction(offer);

    expect(shapeQuestionAnswer(instruction, offer)?.blocks.items).toHaveLength(2);
  });
});
