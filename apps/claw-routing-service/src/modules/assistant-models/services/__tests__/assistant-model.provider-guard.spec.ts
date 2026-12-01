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

  it('leaves other roles free', async () => {
    const { repository, subject } = service();

    await subject.replaceRole(AssistantModelRole.FILE_WRITER, [entry(RouterProvider.ANTHROPIC)]);

    expect(repository.replaceRole).toHaveBeenCalledTimes(1);
  });
});
