import {
  fitVideoHeight,
  fitVideoLength,
  normalizeVideoReadingText,
  readVideoHeight,
  readVideoLength,
  readVideoRequest,
  readVideoShape,
  videoFrameSize,
} from '../video-request.utility';

describe('readVideoLength', () => {
  it.each([
    ['make a 30 second video', 30],
    ['make it 60s', 60],
    ['one minute video', 60],
    ['a minute video', 60],
    ['half a minute', 30],
    ['1.5 minutes', 90],
    ['1 min 30 s', 90],
    ['5 minutes 10 seconds', 310],
    ['1,000 seconds', 1000],
    ['2 hours', 7200],
    ['video de un minuto', 60],
    ['vídeo de 1 minuto e 30 segundos', 90],
    ['vidéo de 45 secondes', 45],
    ['45 Sekunden Video', 45],
    ['video di due minuti', 120],
    ['видео на 1 минуту', 60],
    ['видео 30 секунд', 30],
    ['полминуты', 30],
    ['30秒の動画', 30],
    ['一分钟视频', 60],
    ['三十秒', 30],
    ['เวลา 30 วินาที', 30],
    ['30 सेकंड का वीडियो', 30],
    ['१ मिनट', 60],
    ['فيديو مدته ٣٠ ثانية', 30],
    ['فيديو دقيقة', 60],
    ['دقيقتين', 120],
    ['ویدیو ۲۰ ثانیه', 20],
    ['１分', 60],
  ])('reads %j as %d seconds', (message, seconds) => {
    expect(readVideoLength(message)).toBe(seconds);
  });

  it('reports a length over any maximum exactly as asked', () => {
    expect(readVideoLength('make a 600 second video')).toBe(600);
    expect(readVideoLength('a 20 minute video')).toBe(1200);
  });

  it.each(['a second video of a cat', 'no length here', 'make a video'])(
    'reads no length in %j',
    (message) => {
      expect(readVideoLength(message)).toBeUndefined();
    },
  );
});

describe('readVideoShape', () => {
  it.each([
    ['a reel about cats', '9:16'],
    ['an instagram story', '9:16'],
    ['for tiktok', '9:16'],
    ['youtube shorts', '9:16'],
    ['a vertical video', '9:16'],
    ['9:16', '9:16'],
    ['for YouTube', '16:9'],
    ['landscape please', '16:9'],
    ['16:9', '16:9'],
    ['square video', '1:1'],
    ['1:1', '1:1'],
    ['1280x720', '16:9'],
    ['1080x1920', '9:16'],
    ['فيديو للتيك توك', '9:16'],
    ['вертикальное видео', '9:16'],
    ['Hochformat', '9:16'],
    ['竖屏', '9:16'],
    ['横型', '16:9'],
    ['วิดีโอแนวตั้ง', '9:16'],
  ])('reads %j as %s', (message, shape) => {
    expect(readVideoShape(message)).toBe(shape);
  });

  it.each(['a story about a dog', 'a short video', 'make a video'])(
    'reads no shape in %j',
    (message) => {
      expect(readVideoShape(message)).toBeUndefined();
    },
  );
});

describe('readVideoHeight', () => {
  it.each([
    ['make it 1080p', 1080],
    ['720p', 720],
    ['1280x720', 720],
    ['1080x1920', 1080],
    ['4k', 2160],
    ['full hd', 1080],
    ['hd', 720],
  ])('reads %j as %d', (message, height) => {
    expect(readVideoHeight(message)).toBe(height);
  });

  it('reads no size when none is asked', () => {
    expect(readVideoHeight('make a video')).toBeUndefined();
  });
});

describe('readVideoRequest', () => {
  it('reads length, shape and size together and leaves the rest undefined', () => {
    expect(readVideoRequest('a 1 minute reel in 1080p')).toEqual({
      requestedSeconds: 60,
      shape: '9:16',
      requestedHeight: 1080,
    });
    expect(readVideoRequest('video about coffee')).toEqual({
      requestedSeconds: undefined,
      shape: undefined,
      requestedHeight: undefined,
    });
  });
});

describe('fitVideoLength', () => {
  const limits = { minSeconds: 4, maxSeconds: 60 };

  it('keeps a length inside the limits', () => {
    expect(fitVideoLength(30, limits)).toMatchObject({ status: 'within', usableSeconds: 30 });
  });

  it('never cuts a length over the maximum: it reports it and the longest offered', () => {
    expect(fitVideoLength(120, limits)).toEqual({
      requestedSeconds: 120,
      status: 'over',
      usableSeconds: undefined,
      shortestSeconds: 4,
      longestSeconds: 60,
    });
  });

  it('reports a length under the minimum', () => {
    expect(fitVideoLength(1, limits)).toMatchObject({ status: 'under', requestedSeconds: 1 });
  });
});

describe('fitVideoHeight', () => {
  it('accepts an offered size and reports an unoffered one', () => {
    expect(fitVideoHeight(720, [480, 720])).toMatchObject({ status: 'offered', usableHeight: 720 });
    expect(fitVideoHeight(2160, [480, 720])).toEqual({
      requestedHeight: 2160,
      status: 'not-offered',
      usableHeight: undefined,
      largestOfferedHeight: 720,
    });
  });
});

describe('videoFrameSize', () => {
  it('uses the height as the short side', () => {
    expect(videoFrameSize('16:9', 720)).toEqual({ width: 1280, height: 720 });
    expect(videoFrameSize('16:9', 1080)).toEqual({ width: 1920, height: 1080 });
    expect(videoFrameSize('16:9', 480)).toEqual({ width: 854, height: 480 });
    expect(videoFrameSize('9:16', 720)).toEqual({ width: 720, height: 1280 });
    expect(videoFrameSize('1:1', 720)).toEqual({ width: 720, height: 720 });
  });
});

describe('normalizeVideoReadingText', () => {
  it('turns every digit script into 0-9', () => {
    expect(normalizeVideoReadingText('٣٠ ۳۰ ३० ๓๐ ３０')).toBe('30 30 30 30 30');
  });
});
