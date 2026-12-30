import { type Mock, vi } from 'vitest';

import { RuntimeV2LoopManager } from '../../managers/runtime-v2-loop.manager';
import {
  buildRuntimeV2ModelInstruction,
  isUnfulfilledIntentAfterTools,
} from '../runtime-v2-model-output.utility';

// Owner report, 2026-12-30: the agent stopped after a plan or one small fix, mostly in Arabic. These are the
// sentences it wrote in that session.
describe('a run that stops with the work unfinished', () => {
  const definition = {
    schemaVersion: '2.0',
    name: 'workspace.files',
    version: '2.0.0',
    description: 'Bounded workspace discovery.',
    operations: ['list'],
    riskClasses: ['inspect'],
    targetIds: ['target:workspace'],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  };

  it.each([
    'هكمل مباشرة: هقرأ بقية قواعد التنفيذ المطلوبة.',
    'هبدأ الآن بفحص قواعد التنفيذ.',
    'أنا أتابع التنفيذ، مع الحفاظ على التنقل في السجل.',
    'أنا مستمر؛ وصلت الآن لتعديل سلوك لوحة المفاتيح.',
    'أكمل الآن إصلاح الإرسال من محرر الرسالة.',
    'سأقرأ الآن تعليمات مجلد الإضافة.',
    'هجرّب الأمر الأول كما هو.',
  ])('reads an Arabic announcement as work still owed: %s', (content) => {
    expect(isUnfulfilledIntentAfterTools(content)).toBe(true);
  });

  it.each([
    'تمام، الأمران اشتغلوا بعد تصحيح اسم الحزمة.',
    'أصلحت زر الإرسال وشغلت الاختبارات، وكلها نجحت.',
    'خلصت. لو تحب، هضيف اختبارات للمتصفح.',
    'هذا الأمر يعرض تقديرًا من السجلات المحلية.',
  ])('leaves a finished Arabic answer alone: %s', (content) => {
    expect(isUnfulfilledIntentAfterTools(content)).toBe(false);
  });

  it('tells every run with tools not to stop or ask to continue', () => {
    expect(buildRuntimeV2ModelInstruction([definition] as never)).toContain(
      'never ask whether to continue',
    );
  });

  const toolJson = JSON.stringify({
    kind: 'tool',
    toolName: 'workspace.files',
    toolVersion: '2.0.0',
    operation: 'list',
    arguments: {},
    targetId: 'target:workspace',
  });

  function judge(
    callProvider: Mock,
    content: string,
    readOnly = false,
  ): Promise<{ output: { kind: string; content?: string } }> {
    const loop = new RuntimeV2LoopManager(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { callProvider } as never,
      {} as never,
    );
    const binding = {
      ownerId: 'owner_1',
      threadId: 'thread_1',
      messageId: 'message_1',
      runId: 'run_1',
      provider: 'OLLAMA',
      model: 'minimax-m2.7',
      epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
      toolDefinitions: [definition],
    };
    return (
      loop as unknown as {
        turnWithDriftCorrection: (...args: unknown[]) => Promise<{
          output: { kind: string; content?: string };
        }>;
      }
    ).turnWithDriftCorrection(
      binding,
      { systemPrompt: 'base', runReadOnly: readOnly },
      'MANUAL_MODEL',
      { response: { content }, output: { kind: 'final', content } },
      false,
    );
  }

  it.each([
    'I fixed the Enter key. Shall I continue with the other items?',
    'Done with the first fix. Do you want me to proceed?',
    'أصلحت زر الإرسال. هل تريد أن أكمل باقي النقاط؟',
    'دي خطة التنفيذ. تحب أبدأ؟',
  ])('asks the model to go on instead of asking the user: %s', async (content) => {
    const callProvider = vi.fn().mockResolvedValueOnce({ content: toolJson });

    await expect(judge(callProvider, content)).resolves.toMatchObject({ output: { kind: 'tool' } });
    const sent = (callProvider.mock.calls[0]?.[2] as { systemPrompt: string }).systemPrompt;
    expect(sent).toContain('has not asked you to stop');
  });

  it('keeps the first reply, and never fails the run, when the model asks again', async () => {
    const content = 'I fixed one item. Should I continue?';
    const callProvider = vi.fn().mockResolvedValue({ content: 'Should I continue?' });

    await expect(judge(callProvider, content)).resolves.toMatchObject({
      output: { kind: 'final', content },
    });
    expect(callProvider).toHaveBeenCalledTimes(1);
  });

  it.each([
    'I will delete the old database next. Shall I continue?',
    'I will remove the old uploads folder. Shall I continue?',
    'Next I run rm on the build output. Shall I continue?',
    'Then I push and merge the branch. Shall I continue?',
    'I would send the API key to the server. Shall I continue?',
    'الخطوة التالية إزالة الملفات القديمة. هل أكمل؟',
    'الضغط على زر الإرسال. هل أكمل؟',
    'هكمل وأضغط زر الإرسال الآن. موافق؟',
    'Plan:\n1. Drop the sessions table.\n2. Rebuild it.\n3. Update the docs.\nShall I proceed?',
    'The branch has diverged, so I would force-push it. Should I go ahead?',
    'Next is the production deploy. Shall I continue?',
    'I will overwrite your config with the new one. Do you want me to proceed?',
    'I need your npm credentials for the next step. Let me know if I should continue.',
    'The next step publishes the package. Shall I continue?',
    'الخطوة الجاية هتحذف قاعدة البيانات. تحب أكمل؟',
    'هنشر النسخة على الإنتاج. هل تريد أن أكمل؟',
    'I will delete the logs. Is that fine?',
    'Shall I continue with rewriting the login flow?',
    "I'll delete the build folder. Shall I continue?",
  ])('leaves the question to the user and sends nothing more: %s', async (content) => {
    const callProvider = vi.fn().mockResolvedValue({ content: toolJson });

    await expect(judge(callProvider, content)).resolves.toMatchObject({
      output: { kind: 'final', content },
    });
    expect(callProvider).not.toHaveBeenCalled();
  });

  it.each([
    'One fix is in, shall I continue?',
    'Two points are left. Shall I continue with the rest?',
    'Done with step one. Want me to go on with the next step?',
    'خلصت أول نقطة. أكمل؟',
    'خلصت أول نقطة. هل أتابع باقي النقاط؟',
  ])('answers a bare continue question for the user: %s', async (content) => {
    const callProvider = vi.fn().mockResolvedValueOnce({ content: toolJson });

    await expect(judge(callProvider, content)).resolves.toMatchObject({ output: { kind: 'tool' } });
  });

  // Fail closed: the words may miss a risk, so only a listed read goes on without the user.
  it.each([
    ['workspace.files', 'delete'],
    ['workspace.files', 'create'],
    ['workspace.git', 'push'],
    ['workspace.shell', 'execute'],
  ])('keeps the question when the next call is %s %s', async (toolName, operation) => {
    const content = 'One fix is in. Shall I continue?';
    const call = JSON.stringify({ ...JSON.parse(toolJson), toolName, operation });
    const callProvider = vi.fn().mockResolvedValue({ content: call });

    await expect(judge(callProvider, content)).resolves.toMatchObject({
      output: { kind: 'final', content },
    });
  });

  it('keeps the question even when the reply also announces more work', async () => {
    const content = 'Next I will update the parser. Shall I continue?';
    const callProvider = vi.fn().mockResolvedValue({ content: 'Should I continue?' });

    await expect(judge(callProvider, content)).resolves.toMatchObject({
      output: { kind: 'final', content },
    });
    expect(callProvider).toHaveBeenCalledTimes(1);
  });

  it('says that going on confirms nothing destructive, in the instruction and in the correction', async () => {
    const callProvider = vi.fn().mockResolvedValueOnce({ content: toolJson });

    await judge(callProvider, 'One fix is in. Shall I continue?');

    const sent = (callProvider.mock.calls[0]?.[2] as { systemPrompt: string }).systemPrompt;
    expect(sent).toContain('confirms nothing destructive or out of scope');
    expect(buildRuntimeV2ModelInstruction([definition] as never)).toContain(
      'Destructive or out-of-scope actions still need the user to confirm them first',
    );
  });

  it('lets a read-only Plan run ask before going further', async () => {
    const callProvider = vi.fn();

    await judge(callProvider, 'Here is the plan. Shall I proceed?', true);

    expect(callProvider).not.toHaveBeenCalled();
  });
});
