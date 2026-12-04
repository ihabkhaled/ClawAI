import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { MediaRecordingKind } from '@/enums/media-recording-kind.enum';
import { getDictionary } from '@/lib/i18n/translations';
import { buildRecordingFilename, getVideoLabelKey } from '@/utilities/media-recording.utility';

describe('getVideoLabelKey', () => {
  it.each(['video/webm', 'video/mp4', 'video/quicktime'])(
    'knows a clip the recorder named (%s)',
    (mimeType) => {
      const filename = buildRecordingFilename(MediaRecordingKind.Video, mimeType);
      expect(getVideoLabelKey(filename)).toBe('chat.attachment.videoNote');
    },
  );

  it.each([
    'youtube-video-1a2b3c4d.mp4',
    'tiktok-video-00000000.mp4',
    'holiday.mp4',
    'my video-note-draft.mp4',
    'video-notes.mp4',
  ])('calls %s a video', (filename) => {
    expect(getVideoLabelKey(filename)).toBe('chat.attachment.video');
  });

  it('has its own word in every language', () => {
    const english = getDictionary(Locale.EN).chat.attachment.video;
    for (const locale of Object.values(Locale)) {
      const { video, videoNote } = getDictionary(locale).chat.attachment;
      expect(video, locale).not.toBe('');
      expect(video, locale).not.toBe(videoNote);
      if (locale !== Locale.EN) {
        expect(video, locale).not.toBe(english);
      }
    }
  });
});
