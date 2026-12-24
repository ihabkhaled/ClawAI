import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { saveSpeechSegment } from '@/utilities/message-speech-download.utility';

const createObjectURL = vi.fn(() => 'blob:reading');
const revokeObjectURL = vi.fn();

describe('saveSpeechSegment', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps the address alive until the browser has started the download', () => {
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(
      this: HTMLAnchorElement,
    ) {
      // Safari ignores a click on a link that is not in the page.
      expect(this.isConnected).toBe(true);
      names.push(this.download);
    });

    saveSpeechSegment(
      new Blob(['x'], { type: 'audio/wav' }),
      { index: 1, fileId: 'f', mimeType: 'audio/wav', characters: 1 },
      3,
    );

    expect(names).toEqual([expect.stringMatching(/-2\.wav$/u)]);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:reading');
  });
});
