import { describe, expect, it } from 'vitest';
import {
  audioCapableEntries,
  isStableTranscriptionModel,
  preferCandidates,
  selectPreferredCapabilities,
  selectTranscriptionCandidates,
} from '../transcription-candidates.utility';
import { type TranscriptionSnapshotEntry } from '../../types/transcription.types';

const gemini = (modelKey: string, exposure = 'UNEXPOSED'): TranscriptionSnapshotEntry => ({
  provider: 'GEMINI',
  modelKey,
  modalitiesIn: ['TEXT', 'AUDIO'],
  exposure,
});

const openai = (modelKey: string, exposure = 'UNEXPOSED'): TranscriptionSnapshotEntry => ({
  provider: 'OPENAI',
  modelKey,
  modalitiesIn: ['TEXT', 'AUDIO'],
  exposure,
});

// A 19-row sample of the 63 GEMINI rows prod's connector DB flagged
// supports_audio=true on 2026-09-25 (every row was), in the DB's own
// alphabetical order. The first one is the model every voice note was sent
// to, and Gemini refused it with a 400.
const PROD_GEMINI_AUDIO_ROWS: TranscriptionSnapshotEntry[] = [
  gemini('models/antigravity-preview-05-2026'),
  gemini('models/antigravity-preview-09-2026'),
  gemini('models/aqa'),
  gemini('models/deep-research-preview-04-2026'),
  gemini('models/gemini-2.5-computer-use-preview-10-2025'),
  gemini('models/gemini-2.5-flash', 'EXPOSED'),
  gemini('models/gemini-2.5-flash-image', 'EXPOSED'),
  gemini('models/gemini-2.5-flash-lite', 'EXPOSED'),
  gemini('models/gemini-2.5-flash-native-audio-latest'),
  gemini('models/gemini-2.5-flash-preview-tts'),
  gemini('models/gemini-2.5-pro', 'EXPOSED'),
  gemini('models/gemini-3.1-flash-lite', 'EXPOSED'),
  gemini('models/gemini-3.1-flash-live-preview'),
  gemini('models/gemini-embedding-001'),
  gemini('models/gemma-4-31b-it', 'EXPOSED'),
  gemini('models/imagen-4.0-generate-001'),
  gemini('models/lyria-3-pro-preview'),
  gemini('models/nano-banana-pro-preview', 'EXPOSED'),
  gemini('models/veo-3.1-generate-preview', 'EXPOSED'),
];

describe('isStableTranscriptionModel', () => {
  it.each([
    'models/antigravity-preview-05-2026',
    'models/antigravity-latest',
    'models/gemini-3.1-pro-preview',
    'models/gemini-2.0-flash-exp',
    'models/gemini-2.5-flash-preview-tts',
    'models/gemini-3.1-flash-live-preview',
    'models/gemini-2.5-flash-native-audio-latest',
    'models/imagen-4.0-generate-001',
    'models/veo-3.1-generate-preview',
    'models/lyria-3.5',
    'models/gemini-embedding-001',
    'models/gemini-2.5-flash-image',
    'models/gemma-4-31b-it',
    'models/aqa',
    'models/deep-research-preview-04-2026',
    'models/gemini-2.5-computer-use-preview-10-2025',
    'models/nano-banana-pro-preview',
  ])('treats %s as not a transcription model', (modelKey) => {
    expect(isStableTranscriptionModel(modelKey)).toBe(false);
  });

  it.each([
    'models/gemini-2.5-flash',
    'models/gemini-2.5-flash-lite',
    'gemini-2.5-pro',
    'models/gemini-3.1-flash-lite',
    'gpt-4o-audio',
  ])('treats %s as a stable model', (modelKey) => {
    expect(isStableTranscriptionModel(modelKey)).toBe(true);
  });
});

describe('selectTranscriptionCandidates', () => {
  const GEMINI_FIRST = { provider: 'GEMINI', model: 'gemini-transcribe-1' };
  const GROQ = { provider: 'GROQ', model: 'whisper-large-v3-turbo' };
  const OPENAI = { provider: 'OPENAI', model: 'gpt-transcribe' };
  const groqRow: TranscriptionSnapshotEntry = { provider: 'GROQ', modelKey: 'llama-3.3-70b' };

  it('never puts the antigravity preview first, given the exact prod rows', () => {
    const candidates = selectTranscriptionCandidates([
      ...PROD_GEMINI_AUDIO_ROWS,
      openai('chatgpt-image-latest', 'EXPOSED'),
    ]);

    expect(candidates).toEqual([
      GEMINI_FIRST,
      OPENAI,
      { provider: 'GEMINI', model: 'models/gemini-2.5-flash-lite' },
      { provider: 'GEMINI', model: 'models/gemini-3.1-flash-lite' },
    ]);
  });

  it('puts gemini-transcribe-1, Groq and gpt-transcribe first, in that order, then the extra Gemini rows', () => {
    const candidates = selectTranscriptionCandidates([
      openai('gpt-4o-audio'),
      groqRow,
      gemini('models/gemini-2.5-flash'),
    ]);

    expect(candidates).toEqual([
      GEMINI_FIRST,
      GROQ,
      OPENAI,
      { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
    ]);
  });

  it('follows the admin order for the dedicated transcribers', () => {
    const entries = [openai('gpt-4o-audio'), groqRow, gemini('models/gemini-2.5-flash')];

    expect(selectTranscriptionCandidates(entries, 'groq-openai-gemini').slice(0, 3)).toEqual([
      GROQ,
      OPENAI,
      GEMINI_FIRST,
    ]);
  });

  it('falls back to the default order for a value that is not an allowed order', () => {
    const entries = [openai('gpt-4o-audio'), groqRow, gemini('models/gemini-2.5-flash')];

    expect(selectTranscriptionCandidates(entries, 'groq-only').slice(0, 3)).toEqual([
      GEMINI_FIRST,
      GROQ,
      OPENAI,
    ]);
  });

  it('skips a provider with no connector row and repeats nothing', () => {
    expect(selectTranscriptionCandidates([groqRow])).toEqual([GROQ]);
    expect(
      selectTranscriptionCandidates([
        gemini('models/gemini-transcribe-1'),
        gemini('models/gemini-2.5-flash'),
      ]),
    ).toEqual([GEMINI_FIRST, { provider: 'GEMINI', model: 'models/gemini-2.5-flash' }]);
  });

  it('ranks flash-lite before flash before pro within the extra Gemini rows', () => {
    const candidates = selectTranscriptionCandidates([
      gemini('models/gemini-2.5-pro'),
      gemini('models/gemini-2.5-flash'),
      gemini('models/gemini-2.5-flash-lite'),
    ]);

    expect(candidates.slice(1).map((candidate) => candidate.model)).toEqual([
      'models/gemini-2.5-flash-lite',
      'models/gemini-2.5-flash',
    ]);
  });

  it('prefers an EXPOSED row over an unexposed one of the same rank', () => {
    const candidates = selectTranscriptionCandidates([
      gemini('models/gemini-2.5-flash'),
      gemini('models/gemini-3.5-flash', 'EXPOSED'),
    ]);

    expect(candidates.at(1)?.model).toBe('models/gemini-3.5-flash');
  });

  it('offers OPENAI once: its transcription model is fixed, so more rows add nothing', () => {
    const candidates = selectTranscriptionCandidates([
      openai('gpt-4o-audio'),
      openai('gpt-4o-mini-transcribe'),
    ]);

    expect(candidates).toEqual([OPENAI]);
  });

  it('drops preview/unknown extra rows whenever a dedicated transcriber exists', () => {
    const candidates = selectTranscriptionCandidates([
      gemini('models/antigravity-preview-05-2026'),
      openai('gpt-4o-audio'),
    ]);

    expect(candidates).toEqual([GEMINI_FIRST, OPENAI]);
  });

  it('ignores providers without an adapter', () => {
    const candidates = selectTranscriptionCandidates([
      { provider: 'ANTHROPIC', modelKey: 'claude-audio', modalitiesIn: ['AUDIO'] },
    ]);

    expect(candidates).toEqual([]);
  });

  it('reads the raw supportsAudio flag as well as the AUDIO modality for the extra rows', () => {
    const candidates = selectTranscriptionCandidates([
      { provider: 'GEMINI', modelKey: 'gemini-2.5-flash', supportsAudio: true },
    ]);

    expect(candidates).toEqual([GEMINI_FIRST, { provider: 'GEMINI', model: 'gemini-2.5-flash' }]);
  });
});

describe('preferred models (a chunk caller picks, 2026-12-13)', () => {
  const entries: TranscriptionSnapshotEntry[] = [
    gemini('models/gemini-2.5-flash-lite'),
    gemini('models/gemini-2.5-flash'),
    gemini('models/gemini-3.5-flash'),
    { provider: 'GEMINI', modelKey: 'models/gemini-text-only', modalitiesIn: ['TEXT'] },
    { provider: 'ANTHROPIC', modelKey: 'claude-x', modalitiesIn: ['TEXT', 'AUDIO'] },
    openai('gpt-4o'),
  ];

  it('keeps only audio rows of the walk providers', () => {
    expect(audioCapableEntries(entries).map((entry) => entry.modelKey)).toEqual([
      'models/gemini-2.5-flash-lite',
      'models/gemini-2.5-flash',
      'models/gemini-3.5-flash',
      'gpt-4o',
    ]);
  });

  it('matches a pick with or without the models/ prefix, in the caller order, even past the walk cap', () => {
    const picks = selectPreferredCapabilities(
      [
        { provider: 'GEMINI', model: 'gemini-3.5-flash' },
        { provider: 'GEMINI', model: 'models/gemini-2.5-flash-lite' },
      ],
      audioCapableEntries(entries),
    );
    expect(picks).toEqual([
      { provider: 'GEMINI', model: 'models/gemini-3.5-flash' },
      { provider: 'GEMINI', model: 'models/gemini-2.5-flash-lite' },
    ]);
  });

  it('skips a model the catalog does not list as audio-capable, another provider and a repeat', () => {
    const picks = selectPreferredCapabilities(
      [
        { provider: 'GEMINI', model: 'gemini-text-only' },
        { provider: 'GEMINI', model: 'gemini-unknown' },
        { provider: 'OPENAI', model: 'gemini-2.5-flash' },
        { provider: 'GEMINI', model: 'gemini-2.5-flash' },
        { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
      ],
      audioCapableEntries(entries),
    );
    expect(picks).toEqual([
      { provider: 'OPENAI', model: 'gpt-4o' },
      { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
    ]);
  });

  it('names OpenAI once, whatever model was typed: its call goes to a fixed model', () => {
    const picks = selectPreferredCapabilities(
      [
        { provider: 'OPENAI', model: 'a' },
        { provider: 'OPENAI', model: 'b' },
      ],
      audioCapableEntries(entries),
    );
    expect(picks).toEqual([{ provider: 'OPENAI', model: 'gpt-4o' }]);
  });

  it('puts the picks first and removes them from the walk; no picks leaves the walk as is', () => {
    const walk = [
      { provider: 'GEMINI', model: 'models/gemini-2.5-flash-lite' },
      { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
      { provider: 'OPENAI', model: 'gpt-4o' },
    ];
    expect(preferCandidates([], walk)).toBe(walk);
    expect(
      preferCandidates(
        [
          { provider: 'OPENAI', model: 'gpt-4o' },
          { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
        ],
        walk,
      ),
    ).toEqual([
      { provider: 'OPENAI', model: 'gpt-4o' },
      { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
      { provider: 'GEMINI', model: 'models/gemini-2.5-flash-lite' },
    ]);
  });
});
