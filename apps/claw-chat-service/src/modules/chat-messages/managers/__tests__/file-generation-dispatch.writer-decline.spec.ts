import { describe, expect, it, vi } from 'vitest';

import { FileGenerationDispatchManager } from '../file-generation-dispatch.manager';

// Found on the running stack: a writer that answered "I'm sorry, I can't help with that request."
// came out as a finished PDF holding that sentence, took one place and was charged. A decline is
// chat text: no file, and the place goes back (`HANDED_OVER`). A real letter of apology is a file.
function setup(writerContent: string) {
  const access = {
    reserveFeature: vi.fn().mockResolvedValue({ allowed: true, reservationId: 'r1' }),
    settleFeature: vi.fn(),
    allowedAutomaticModels: async (_userId: string, models: unknown[]) => models,
  };
  const callProvider = vi.fn().mockResolvedValue({
    content: writerContent,
    provider: 'OLLAMA',
    model: 'm',
    latencyMs: 1,
    usedFallback: false,
  });
  const generate = vi.fn().mockResolvedValue('gen-1');
  const manager = new FileGenerationDispatchManager(
    { log: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as never,
    access as never,
    { resolve: vi.fn().mockResolvedValue([{ provider: 'OLLAMA', model: 'm' }]) } as never,
    undefined,
    callProvider,
    { generate } as never,
  );
  const run = (prompt: string) =>
    manager.callFileGenerationService(
      { userId: 'u1', threadMessages: [{ role: 'USER', content: prompt }], memories: [] } as never,
      Date.now(),
      false,
    );
  return { run, access, generate };
}

describe('a writer that declines', () => {
  it.each([
    ['write a pdf about cats', "I'm sorry, I can't help with that request."],
    ['اعمل ملف pdf عن القطط', 'عذرًا، لا أستطيع مساعدتك في هذا الطلب.'],
    ['اعملي ملف pdf عن القطط', 'آسف، مقدرش أساعدك في الطلب ده.'],
    ['fais un pdf sur les chats', 'Désolé, je ne peux pas vous aider avec cette demande.'],
    ['haz un pdf sobre gatos', 'Lo siento, no puedo ayudarte con esa solicitud.'],
  ])('%s: shown as chat text, no file, the place given back', async (prompt, declined) => {
    const { run, generate, access } = setup(declined);

    const response = await run(prompt);

    expect(response.content).toBe(declined);
    expect(response.fileGenerationId).toBeUndefined();
    expect(generate).not.toHaveBeenCalled();
    expect(access.settleFeature).toHaveBeenCalledWith('r1', 'RELEASE', {
      reason: 'HANDED_OVER',
      code: 'WRITER_DECLINED',
    });
    expect(access.settleFeature).not.toHaveBeenCalledWith('r1', 'CONSUME');
  });

  it.each([
    [
      'write an apology letter to my customer as pdf',
      'Dear Ms. Alvarez,\n\nI am sorry for the delay in delivering your order. We apologize for the inconvenience and have refunded your shipping cost.\n\nSincerely,\nDana',
    ],
    [
      'اكتب خطاب اعتذار لعميلي pdf',
      'السيد العميل الكريم،\n\nنعتذر بشدة عن التأخير في توصيل طلبكم، وقد أعدنا لكم رسوم الشحن.\n\nمع خالص التقدير',
    ],
    [
      'اعملي خطاب اعتذار للعميل pdf',
      'عزيزي العميل،\n\nأنا آسف جدًا يا فندم على التأخير. الطلب هيوصلك بكرة إن شاء الله.',
    ],
    [
      'rédige une lettre d’excuses à mon client en pdf',
      'Cher client,\n\nNous sommes désolés pour le retard de votre commande. Les frais de port vous sont remboursés.',
    ],
    [
      'escribe una carta de disculpas para mi cliente en pdf',
      'Estimado cliente:\n\nLamentamos el retraso en la entrega de su pedido. Le pedimos disculpas por las molestias.',
    ],
  ])('still makes the file for a real letter of apology: %s', async (prompt, letter) => {
    const { run, generate, access } = setup(letter);

    const response = await run(prompt);

    expect(generate).toHaveBeenCalledOnce();
    expect(response.fileGenerationId).toBe('gen-1');
    expect(access.settleFeature).not.toHaveBeenCalledWith('r1', 'RELEASE', expect.anything());
  });
});
