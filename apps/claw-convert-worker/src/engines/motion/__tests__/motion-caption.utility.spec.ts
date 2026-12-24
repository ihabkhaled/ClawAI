import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { captionPng, captionReserve, escapeXml, wrapLines } from '../motion-caption.utility';

describe('wrapLines', () => {
  it('breaks at spaces and keeps every word', () => {
    expect(wrapLines('one two three four', 9)).toEqual(['one two', 'three', 'four']);
  });

  it('cuts a line of Chinese, which has no spaces, by letter', () => {
    expect(wrapLines('今天天气很好我们去公园', 4)).toEqual(['今天天气', '很好我们', '去公园']);
  });

  it('gives nothing for blank text', () => {
    expect(wrapLines('   ', 10)).toEqual([]);
  });
});

describe('escapeXml', () => {
  it('turns markup into letters and drops control characters', () => {
    expect(escapeXml('<a href="x">&\u0007</a>')).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;',
    );
  });
});

describe('captionPng', () => {
  it('is a transparent picture of the frame size', async () => {
    const look = {
      background: '#14202E',
      text: '#FFFFFF',
      opacity: 0.86,
      bottom: 0.08,
      radius: 0.012,
    };
    const png = await captionPng('مرحبا بالعالم', { width: 640, height: 360 }, look);
    const meta = await sharp(png).metadata();
    expect([meta.width, meta.height, meta.hasAlpha]).toEqual([640, 360, true]);
    const { channels } = await sharp(png).stats();
    expect(channels[3]?.max).toBe(255);
    expect(channels[3]?.min).toBe(0);
  });

  it('draws no band when the style has none, and still shows the words', async () => {
    const look = { background: '#000000', text: '#FFD60A', opacity: 0, bottom: 0.07, radius: 0 };
    const png = await captionPng('今天天气很好', { width: 640, height: 360 }, look);
    const { channels } = await sharp(png).stats();
    expect(channels[3]?.max).toBe(255);
  });
});

describe('captionReserve', () => {
  const look = {
    background: '#14202E',
    text: '#FFFFFF',
    opacity: 0.86,
    bottom: 0.08,
    radius: 0.012,
  };
  const size = { width: 1280, height: 720 };

  it('is nothing for blank text', () => {
    expect(captionReserve('   ', size, look)).toBe(0);
  });

  it('covers at least the room under the baseline, and grows with the lines', () => {
    const one = captionReserve('Short words', size, look);
    const many = captionReserve('Many words '.repeat(30), size, look);
    expect(one).toBeGreaterThan(size.height * look.bottom);
    expect(many).toBeGreaterThan(one);
    expect(many).toBeLessThan(size.height / 2);
  });
});
