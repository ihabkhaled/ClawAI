import { recordingScanTarget } from '../transcribe-scan.utility';

describe('recordingScanTarget (what the pipeline is shown for a recording, ADR-262)', () => {
  it('never carries the caller name, only a neutral one with the vetted extension', () => {
    const target = recordingScanTarget(
      { kind: 'audio', mimeType: 'audio/mpeg' },
      'https://x.example/private path/Jane Doe interview.MP3',
    );
    expect(target).toEqual({ filename: 'recording.mp3', mimeType: 'audio/mpeg' });
  });

  it.each([
    ['clip.mp4', 'video/mp4'],
    ['clip.MOV', 'video/quicktime'],
    ['clip.webm', 'video/webm'],
    ['clip.mkv', 'video/x-matroska'],
  ])('scans %s as a %s so the magic-byte check applies to video too', (name, mime) => {
    expect(recordingScanTarget({ kind: 'video', mimeType: '' }, name).mimeType).toBe(mime);
  });
});
