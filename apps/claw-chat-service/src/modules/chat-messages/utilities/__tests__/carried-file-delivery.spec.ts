import { describe, expect, it } from 'vitest';
import type { LlmResponse } from '../../types/execution.types';
import type { FileDeliveryEntry } from '../../types/file-delivery.types';
import { buildFileDeliveryMetaPart } from '../answer-outcome-metadata.utility';

const entry = (fileId: string, carried?: true): FileDeliveryEntry => ({
  fileId,
  filename: `${fileId}.png`,
  mimeType: 'image/png',
  provider: 'GEMINI',
  model: 'm',
  mode: 'NATIVE_IMAGE' as FileDeliveryEntry['mode'],
  ...(carried === undefined ? {} : { carried }),
});

const answer = (fileDelivery: FileDeliveryEntry[]): LlmResponse =>
  ({ fileDelivery }) as unknown as LlmResponse;

// Live, 2026-12-31: a picture sent several turns earlier showed again under a Python answer. It is
// still given to the model (ADR-152); the answer just does not list it as one of its files.
describe('buildFileDeliveryMetaPart with files from earlier turns', () => {
  it('lists only the files of this turn', () => {
    expect(
      buildFileDeliveryMetaPart(answer([entry('new'), entry('old', true)])).fileDelivery,
    ).toEqual([entry('new')]);
  });

  it('lists nothing when the turn attached nothing', () => {
    expect(buildFileDeliveryMetaPart(answer([entry('old', true)]))).not.toHaveProperty(
      'fileDelivery',
    );
  });
});
