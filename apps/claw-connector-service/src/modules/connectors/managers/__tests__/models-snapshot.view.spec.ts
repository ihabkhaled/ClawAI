import { describe, expect, it } from 'vitest';

import { toSnapshotView } from '../../utilities/snapshot-view.utility';
import { type UpstreamModelSnapshotEntry } from '../../types/connectors.types';

const entry = (over: Partial<UpstreamModelSnapshotEntry> = {}): UpstreamModelSnapshotEntry => ({
  provider: 'OPENAI',
  modelKey: 'made-up',
  displayName: 'Made up',
  isLocal: false,
  modalitiesIn: ['TEXT'],
  modalitiesOut: ['TEXT'],
  contextWindowTokens: 1000,
  maxOutputTokens: 100,
  exposure: 'EXPOSED',
  kind: 'CHAT',
  promptCaching: false,
  supportsTools: true,
  inputCostPerMTokMicroUsd: 1,
  outputCostPerMTokMicroUsd: 2,
  ...over,
});

const media = entry({ modelKey: 'picture', mediaKind: 'IMAGE', modalitiesOut: ['IMAGE'] });
const hidden = entry({ modelKey: 'hidden', exposure: 'UNEXPOSED' });
const rows = [entry(), media, hidden];
const keys = (view: string): string[] => Object.keys(toSnapshotView(rows, view)[0] ?? {}).sort();

describe('toSnapshotView', () => {
  it.each([undefined, '', 'something-newer'])('answers everything for view %s', (view) => {
    expect(toSnapshotView(rows, view)).toEqual(rows);
  });

  it('gives each caller only what it reads', () => {
    expect(keys('capability')).toEqual([
      'contextWindowTokens',
      'exposure',
      'kind',
      'maxOutputTokens',
      'modalitiesIn',
      'modelKey',
      'promptCaching',
      'provider',
      'supportsTools',
    ]);
    expect(keys('audio')).toEqual(['exposure', 'modalitiesIn', 'modelKey', 'provider']);
    expect(keys('exposed')).toEqual(['exposure', 'kind', 'modelKey', 'provider']);
    expect(keys('highlight')).toEqual([
      'exposure',
      'inputCostPerMTokMicroUsd',
      'kind',
      'modalitiesIn',
      'modalitiesOut',
      'modelKey',
      'outputCostPerMTokMicroUsd',
      'provider',
    ]);
  });

  it('leaves out rows the caller would drop anyway', () => {
    expect(toSnapshotView(rows, 'media')).toEqual([
      { provider: 'OPENAI', modelKey: 'picture', mediaKind: 'IMAGE', exposure: 'EXPOSED' },
    ]);
    expect(toSnapshotView(rows, 'exposed').map((row) => row.modelKey)).toEqual([
      'made-up',
      'picture',
    ]);
    // Transcription counts a provider as connected from any of its rows.
    expect(toSnapshotView(rows, 'audio')).toHaveLength(3);
  });
});
