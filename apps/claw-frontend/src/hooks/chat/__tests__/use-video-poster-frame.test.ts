import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useVideoPosterFrame } from '@/hooks/chat/use-video-poster-frame';

describe('useVideoPosterFrame', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('seeks a third of the way in and draws that frame', () => {
    const original = document.createElement.bind(document);
    let video: HTMLVideoElement | undefined;
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const element = original(tag);
      if (tag === 'video') {
        video = element as HTMLVideoElement;
        Object.defineProperties(video, {
          duration: { value: 15 },
          videoWidth: { value: 320 },
          videoHeight: { value: 180 },
        });
      }
      if (tag === 'canvas') {
        Object.assign(element, {
          getContext: () => ({ drawImage: vi.fn() }),
          toDataURL: () => 'data:image/jpeg;base64,xx',
        });
      }
      return element;
    });

    const { result } = renderHook(() => useVideoPosterFrame('blob:v'));
    expect(result.current).toBeNull();

    act(() => {
      video?.dispatchEvent(new Event('loadedmetadata'));
    });
    expect(video?.currentTime).toBe(5);
    act(() => {
      video?.dispatchEvent(new Event('seeked'));
    });
    expect(result.current).toBe('data:image/jpeg;base64,xx');
  });

  it('is null without a video', () => {
    const { result } = renderHook(() => useVideoPosterFrame(null));
    expect(result.current).toBeNull();
  });
});
