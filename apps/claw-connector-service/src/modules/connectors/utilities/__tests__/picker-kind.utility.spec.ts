import { isPickerKind } from '../picker-kind.utility';

describe('isPickerKind', () => {
  it('keeps chat, speech out, image out and video out', () => {
    expect(isPickerKind('CHAT', 'gpt-5')).toBe(true);
    expect(isPickerKind('AUDIO', 'gpt-4o-mini-tts')).toBe(true);
    expect(isPickerKind('IMAGE', 'grok-imagine-image')).toBe(true);
    expect(isPickerKind('VIDEO', 'grok-imagine-video')).toBe(true);
  });

  it('never lists transcription, decision, embedding, reranker, tool or input-only audio', () => {
    expect(isPickerKind('TRANSCRIPTION', 'whisper-1')).toBe(false);
    expect(isPickerKind('DECISION', 'clef-2')).toBe(false);
    expect(isPickerKind('EMBEDDING', 'text-embedding-3-small')).toBe(false);
    expect(isPickerKind('RERANKER', 'bge-reranker-v2')).toBe(false);
    expect(isPickerKind('TOOL', 'aqa')).toBe(false);
    expect(isPickerKind('AUDIO', 'whisper-1')).toBe(false);
  });

  it('refuses an IMAGE or VIDEO row whose id the shared media tables do not know', () => {
    expect(isPickerKind('IMAGE', 'unknown-diffuser')).toBe(false);
    expect(isPickerKind('VIDEO', 'unknown-mover')).toBe(false);
  });
});
