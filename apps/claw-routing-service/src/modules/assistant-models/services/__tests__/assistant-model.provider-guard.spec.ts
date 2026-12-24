import { describe, expect, it, vi } from 'vitest';

import { AssistantModelRole, RouterProvider } from '../../../../generated/prisma';
import { AssistantModelService } from '../assistant-model.service';

const entry = (provider: RouterProvider) => ({
  provider,
  modelAlias: 'some-model',
  enabled: true,
  timeoutMs: 6_000,
  maxTokens: 64,
});

const service = () => {
  const repository = { replaceRole: vi.fn(async () => {}), findByRole: vi.fn(async () => []) };
  return { repository, subject: new AssistantModelService(repository as never) };
};

describe('AssistantModelService.replaceRole', () => {
  it('refuses a model research-service cannot dial and writes nothing', async () => {
    const { repository, subject } = service();

    await expect(
      subject.replaceRole(AssistantModelRole.RESEARCH_VALIDATION, [
        entry(RouterProvider.GEMINI),
        entry(RouterProvider.ANTHROPIC),
      ]),
    ).rejects.toMatchObject({ code: 'ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED', status: 400 });
    expect(repository.replaceRole).not.toHaveBeenCalled();
  });

  it('takes Gemini and Ollama Cloud, and an empty list (the check is off)', async () => {
    const { repository, subject } = service();

    await subject.replaceRole(AssistantModelRole.RESEARCH_VALIDATION, [
      entry(RouterProvider.GEMINI),
      entry(RouterProvider.OLLAMA_CLOUD),
    ]);
    await subject.replaceRole(AssistantModelRole.RESEARCH_VALIDATION, []);

    expect(repository.replaceRole).toHaveBeenCalledTimes(2);
  });

  it.each([AssistantModelRole.RESEARCH_PLANNER, AssistantModelRole.RESEARCH_NOTES])(
    'takes Gemini and Ollama Cloud for %s and refuses the rest',
    async (role) => {
      const { repository, subject } = service();

      await subject.replaceRole(role, [
        entry(RouterProvider.GEMINI),
        entry(RouterProvider.OLLAMA_CLOUD),
      ]);
      await expect(subject.replaceRole(role, [entry(RouterProvider.OPENAI)])).rejects.toMatchObject(
        { code: 'ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED', status: 400 },
      );
      expect(repository.replaceRole).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [AssistantModelRole.HARNESS_COUNCIL, RouterProvider.OPENAI],
    [AssistantModelRole.HARNESS_COUNCIL, RouterProvider.GEMINI],
    [AssistantModelRole.RESEARCH_GATE, RouterProvider.OPENAI],
    [AssistantModelRole.RESEARCH_GATE, RouterProvider.ANTHROPIC],
    [AssistantModelRole.TTS_VOICE, RouterProvider.OLLAMA_CLOUD],
  ])('refuses a model the %s caller cannot dial: %s', async (role, provider) => {
    const { repository, subject } = service();

    await expect(subject.replaceRole(role, [entry(provider)])).rejects.toMatchObject({
      code: 'ASSISTANT_MODEL_PROVIDER_NOT_SUPPORTED',
    });
    expect(repository.replaceRole).not.toHaveBeenCalled();
  });

  // 2026-12-24: "Read aloud" reads Grok and OpenRouter speech models too.
  it('takes Gemini, Grok, OpenRouter and OpenAI for TTS_VOICE', async () => {
    const { repository, subject } = service();

    await subject.replaceRole(AssistantModelRole.TTS_VOICE, [
      entry(RouterProvider.GROK),
      entry(RouterProvider.OPENROUTER),
      entry(RouterProvider.GEMINI),
      entry(RouterProvider.OPENAI),
    ]);

    expect(repository.replaceRole).toHaveBeenCalledTimes(1);
  });

  // 2026-12-24: Gemini is the research gate's last backup, so it may be listed after the Ollama models.
  it('takes Ollama Cloud, local Ollama and Gemini for RESEARCH_GATE', async () => {
    const { repository, subject } = service();

    await subject.replaceRole(AssistantModelRole.RESEARCH_GATE, [
      entry(RouterProvider.OLLAMA_CLOUD),
      entry(RouterProvider.OLLAMA),
      entry(RouterProvider.GEMINI),
    ]);

    expect(repository.replaceRole).toHaveBeenCalledTimes(1);
  });

  it('leaves other roles free', async () => {
    const { repository, subject } = service();

    await subject.replaceRole(AssistantModelRole.FILE_WRITER, [entry(RouterProvider.ANTHROPIC)]);

    expect(repository.replaceRole).toHaveBeenCalledTimes(1);
  });
});
