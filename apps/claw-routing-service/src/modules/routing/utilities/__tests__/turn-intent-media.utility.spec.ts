import { describe, expect, it } from 'vitest';
import { TURN_INTENT_MEDIA_INSTRUCTION } from '../../constants/turn-intent.constants';
import type { TurnIntentAnswer, TurnIntentRequest } from '../../types/turn-intent.types';
import {
  applyMediaIntent,
  buildTurnIntentPrompt,
  modelTurnIntentPayload,
  readMediaIntent,
  validateTurnIntentAnswer,
} from '../turn-intent.utility';

const request = (extra: Partial<TurnIntentRequest> = {}): TurnIntentRequest => ({
  message: 'video',
  ...extra,
});

const answer = (intent: TurnIntentAnswer['intent'], media?: unknown): TurnIntentAnswer => ({
  intent,
  fileFormat: null,
  confidence: 0.9,
  ...(media === undefined ? {} : { media }),
});

describe('readMediaIntent', () => {
  it('keeps every stated field', () => {
    expect(
      readMediaIntent({
        seconds: 30,
        shape: '9:16',
        height: 720,
        style: 'neon',
        look: 'FILMED',
        voice: true,
        voiceLanguage: 'ar-EG',
        music: false,
        source: 'LAST_VIDEO',
      }),
    ).toEqual({
      seconds: 30,
      shape: '9:16',
      height: 720,
      style: 'neon',
      look: 'FILMED',
      voice: true,
      voiceLanguage: 'ar-EG',
      music: false,
      source: 'LAST_VIDEO',
    });
  });

  it('leaves out unsaid fields and nulls, never fills a default', () => {
    expect(readMediaIntent({ seconds: null, shape: null, voice: null })).toBeUndefined();
    expect(readMediaIntent({ shape: '1:1', seconds: null })).toEqual({ shape: '1:1' });
  });

  it('drops one bad field and keeps the others', () => {
    expect(
      readMediaIntent({ seconds: 'thirty', shape: '4:3', height: 999, style: 'x', music: true }),
    ).toEqual({ music: true });
    expect(readMediaIntent({ seconds: 7.5, voiceLanguage: 'not a tag!', look: 'drawn' })).toBe(
      undefined,
    );
    expect(readMediaIntent({ seconds: 0 })).toBeUndefined();
    expect(readMediaIntent({ seconds: 36_001 })).toBeUndefined();
  });

  it('reads nothing from a value that is not an object', () => {
    for (const bad of [undefined, null, 'x', 5, ['a'], true]) {
      expect(readMediaIntent(bad)).toBeUndefined();
    }
  });
});

describe('applyMediaIntent', () => {
  it('keeps the media part of a VIDEO turn under mediaIntent and removes the raw one', () => {
    const result = applyMediaIntent(answer('VIDEO', { seconds: 60, shape: '16:9' }), request());
    expect(result.mediaIntent).toEqual({ seconds: 60, shape: '16:9' });
    expect(result).not.toHaveProperty('media');
  });

  it('gives a plain question about video no media part, whatever the model wrote', () => {
    const result = applyMediaIntent(answer('TEXT', { seconds: 30, shape: '9:16' }), request());
    expect(result.mediaIntent).toBeUndefined();
    expect(result).not.toHaveProperty('media');
    expect(
      applyMediaIntent(answer('FILE', { seconds: 30 }), request()).mediaIntent,
    ).toBeUndefined();
  });

  it('leaves a VIDEO turn that said nothing without a media part', () => {
    expect(applyMediaIntent(answer('VIDEO'), request()).mediaIntent).toBeUndefined();
    expect(applyMediaIntent(answer('VIDEO', {}), request()).mediaIntent).toBeUndefined();
  });

  it('keeps a source only when it is in this turn', () => {
    const media = { seconds: 10, source: 'ATTACHED_IMAGE' };
    expect(applyMediaIntent(answer('VIDEO', media), request()).mediaIntent).toEqual({
      seconds: 10,
    });
    expect(
      applyMediaIntent(answer('VIDEO', media), request({ attachmentMimeTypes: ['image/png'] }))
        .mediaIntent,
    ).toEqual(media);
  });

  it('checks the last video and the last answer against the previous turn', () => {
    const lastVideo = answer('VIDEO', { source: 'LAST_VIDEO' });
    expect(applyMediaIntent(lastVideo, request()).mediaIntent).toBeUndefined();
    expect(
      applyMediaIntent(lastVideo, request({ previousTurnKind: 'TEXT' })).mediaIntent,
    ).toBeUndefined();
    expect(applyMediaIntent(lastVideo, request({ previousTurnKind: 'VIDEO' })).mediaIntent).toEqual(
      { source: 'LAST_VIDEO' },
    );
    const lastAnswer = answer('VIDEO', { source: 'LAST_ANSWER' });
    expect(applyMediaIntent(lastAnswer, request()).mediaIntent).toBeUndefined();
    expect(applyMediaIntent(lastAnswer, request({ previousTurnKind: 'TEXT' })).mediaIntent).toEqual(
      { source: 'LAST_ANSWER' },
    );
  });

  it('takes a document as the source only when one is attached or listed', () => {
    const media = { source: 'ATTACHED_FILE' };
    expect(
      applyMediaIntent(answer('VIDEO', media), request({ attachmentMimeTypes: ['image/png'] }))
        .mediaIntent,
    ).toBeUndefined();
    expect(
      applyMediaIntent(
        answer('VIDEO', media),
        request({ attachmentMimeTypes: ['application/pdf'] }),
      ).mediaIntent,
    ).toEqual(media);
    expect(
      applyMediaIntent(
        answer('VIDEO', media),
        request({ fileManifest: { items: [{ handle: 'ATT1', name: 'a.pdf', family: null }] } }),
      ).mediaIntent,
    ).toEqual(media);
  });

  it('drops a voice language for a video that is to have no voice', () => {
    expect(
      applyMediaIntent(answer('VIDEO', { voice: false, voiceLanguage: 'en' }), request())
        .mediaIntent,
    ).toEqual({ voice: false });
    expect(
      applyMediaIntent(answer('VIDEO', { voiceLanguage: 'ar' }), request()).mediaIntent,
    ).toEqual({ voiceLanguage: 'ar' });
  });
});

describe('the media part on the wire', () => {
  it('is published on a VIDEO payload and nowhere else', () => {
    const video = applyMediaIntent(answer('VIDEO', { seconds: 15 }), request());
    expect(modelTurnIntentPayload(video, false)).toMatchObject({
      kind: 'VIDEO',
      media: { seconds: 15 },
    });
    const text = applyMediaIntent(answer('TEXT', { seconds: 15 }), request());
    expect(modelTurnIntentPayload(text, false)).not.toHaveProperty('media');
    expect(modelTurnIntentPayload(answer('VIDEO'), false)).not.toHaveProperty('media');
  });

  it('is asked for in the prompt, with the unsaid-means-absent rule', () => {
    const prompt = buildTurnIntentPrompt(request());
    expect(prompt).toContain(TURN_INTENT_MEDIA_INSTRUCTION);
    expect(prompt).toContain('Unsaid means absent');
    expect(prompt).toContain('TEXT with no "media"');
  });

  it('is accepted by the answer schema without losing the kind when a field drifts', () => {
    const raw = JSON.stringify({
      intent: 'VIDEO',
      fileFormat: null,
      confidence: 0.9,
      media: { seconds: 'x', shape: '9:16' },
    });
    const result = validateTurnIntentAnswer(raw);
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(applyMediaIntent(result.decision, request()).mediaIntent).toEqual({ shape: '9:16' });
  });

  it('still accepts an answer with no media key', () => {
    expect(
      validateTurnIntentAnswer('{"intent":"TEXT","fileFormat":null,"confidence":0.9}').valid,
    ).toBe(true);
  });
});
