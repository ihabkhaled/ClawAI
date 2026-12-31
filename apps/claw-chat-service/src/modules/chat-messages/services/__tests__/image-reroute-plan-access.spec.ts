import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MessageRoutedData } from '../../types/execution.types';
import { ChatMessagesService } from '../chat-messages.service';

// chat-service moves some turns to a picture model after routing: "another one" after a picture, and an edit of an
// attached one. Routing's plan gate never saw that model, so it is checked here.
type Overrides = {
  applyFollowUpOverrides: (
    payload: MessageRoutedData,
    thread: { userId: string; lastProvider: string | null; lastModel: string | null },
    messages: unknown[],
  ) => Promise<MessageRoutedData>;
};

const REFUSED = {
  messageId: 'm1',
  threadId: 't1',
  routingMode: 'AUTO',
  selectedProvider: 'UNAVAILABLE',
  selectedModel: 'NONE',
  routingRefusalCode: 'MODEL_NOT_ALLOWED_FOR_PLAN',
  timestamp: '2026-12-31T00:00:00.000Z',
} as MessageRoutedData;
const AFTER_PICTURE = { userId: 'u1', lastProvider: 'IMAGE_GEMINI', lastModel: 'nano-banana' };
const NEW_THREAD = { userId: 'u1', lastProvider: null, lastModel: null };
const pictureAnswer = { role: 'ASSISTANT', content: '', metadata: { type: 'image_generation' } };
const user = (content: string, metadata: unknown = null) => ({ role: 'USER', content, metadata });
const EDIT = [user('remove the background', { fileIds: ['img-1'] })];

describe('a turn chat-service moves to a picture model', () => {
  const ctor = ChatMessagesService as unknown as new (...args: unknown[]) => ChatMessagesService;
  const service = new ctor(...new Array(22).fill({})) as unknown as Overrides;
  const allowedAutomaticModels = vi.fn();
  const hasPlanFeatureFor = vi.fn();
  Object.assign(service, {
    attachmentInfo: { mimeTypes: vi.fn().mockResolvedValue(['image/png']) },
    accessControlService: { allowedAutomaticModels, hasPlanFeatureFor },
  });

  beforeEach(() => {
    allowedAutomaticModels.mockReset().mockResolvedValue([]);
    hasPlanFeatureFor.mockReset().mockResolvedValue(true);
  });

  it.each([
    ['another one after a picture', AFTER_PICTURE, [pictureAnswer, user('another one')]],
    ['an edit of an attached picture', NEW_THREAD, EDIT],
  ])('%s: stays refused when the plan has no such model', async (_label, thread, messages) => {
    expect(await service.applyFollowUpOverrides(REFUSED, thread, messages)).toBe(REFUSED);
  });

  it.each([
    ['another one after a picture', AFTER_PICTURE, [pictureAnswer, user('another one')]],
    ['an edit of an attached picture', NEW_THREAD, EDIT],
  ])('%s: moves when the plan has the model', async (_label, thread, messages) => {
    allowedAutomaticModels.mockImplementation(async (_userId: string, models: unknown[]) => models);

    const out = await service.applyFollowUpOverrides(REFUSED, thread, messages);

    expect(out.selectedProvider).toMatch(/^IMAGE_/u);
    expect(allowedAutomaticModels).toHaveBeenCalledWith('u1', [
      { provider: out.selectedProvider, model: out.selectedModel },
    ]);
  });

  it('still moves when the plan has no pictures at all, so the user is told that', async () => {
    hasPlanFeatureFor.mockResolvedValue(false);

    const out = await service.applyFollowUpOverrides(REFUSED, NEW_THREAD, EDIT);

    expect(out.selectedProvider).toMatch(/^IMAGE_/u);
  });

  it('asks nothing for a picture model routing chose itself', async () => {
    const routed = { ...REFUSED, selectedProvider: 'IMAGE_GEMINI', selectedModel: 'nano-banana' };

    await service.applyFollowUpOverrides(routed, NEW_THREAD, [user('draw a cat')]);

    expect(allowedAutomaticModels).not.toHaveBeenCalled();
  });
});
