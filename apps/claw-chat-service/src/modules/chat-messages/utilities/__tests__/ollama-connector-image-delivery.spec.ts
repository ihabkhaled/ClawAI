import { modelMatchKey } from '@claw/shared-utilities';
import { describe, expect, it } from 'vitest';

import { FileDeliveryMode } from '../../../../common/enums/file-delivery-mode.enum';
import type { FileContentResponse } from '../../types/context.types';
import type { ModelsSnapshotIndex } from '../../types/model-capability.types';
import { resolveAttachmentDelivery } from '../attachment-delivery.utility';
import { resolveModelMediaCapabilities } from '../model-capability.utility';
import { transformOpenAiMessagesToOllama } from '../ollama-message-shape.utility';
import { blindImageDecisions } from '../vision-helper.utility';

// connector-service now stores what Ollama reports (2026-12-01), so an Ollama CONNECTOR model can
// have a catalog row that says it reads images. This is the whole path such a row opens: the image
// is sent natively, in the shape `/api/chat` reads. A row without it keeps the helper-vision path.

const IMAGE = {
  id: 'file-1',
  filename: 'photo.png',
  mimeType: 'image/png',
  content: 'aGVsbG8=',
  extractedText: null,
  ingestionStatus: 'COMPLETED',
} as unknown as FileContentResponse;

const row = (modelKey: string, modalitiesIn: string[]) =>
  [modelMatchKey('OLLAMA', modelKey), { provider: 'OLLAMA', modelKey, modalitiesIn }] as const;

const INDEX = new Map([
  row('gemma4:31b', ['TEXT', 'IMAGE_INPUT']),
  row('gpt-oss:120b', ['TEXT']),
]) as unknown as ModelsSnapshotIndex;

const planFor = (model: string) =>
  resolveAttachmentDelivery([IMAGE], resolveModelMediaCapabilities(INDEX, 'OLLAMA', model), {
    provider: 'OLLAMA',
    model,
    nativeVideoTransport: false,
  });

describe('an image on an Ollama connector model', () => {
  it('is sent natively when the catalog row says the model reads images', () => {
    const [decision] = planFor('gemma4:31b');

    expect(decision).toMatchObject({ mode: FileDeliveryMode.NATIVE_IMAGE, sendNative: true });
  });

  it('is withheld from a model without it, and stays open to helper vision', () => {
    const decisions = planFor('gpt-oss:120b');

    expect(decisions[0]).toMatchObject({
      mode: FileDeliveryMode.OMITTED_NO_VISION,
      sendNative: false,
    });
    expect(blindImageDecisions({ decisions } as never)).toHaveLength(1);
  });

  it("reaches Ollama's /api/chat as bare base64 in `images`, not as image_url parts", () => {
    const shaped = transformOpenAiMessagesToOllama([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is this?' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,aGVsbG8=' } },
        ],
      },
    ]);

    expect(shaped.messages).toEqual([
      { role: 'user', content: 'What is this?', images: ['aGVsbG8='] },
    ]);
    expect(shaped.warnings).toEqual([]);
  });
});
