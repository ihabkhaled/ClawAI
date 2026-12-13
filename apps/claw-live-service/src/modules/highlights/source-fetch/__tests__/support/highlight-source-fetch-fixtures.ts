// Answers of the paid fetch service, as measured on 2026-12-13. Fake values only.

export const FETCH_TOKEN = 'fake-fetch-key-FAKEFAKEFAKEFAKE';
export const VIDEO_ID = 'jNQXAC9IVRw';
export const WATCH_URL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
export const LINK_URL = 'https://syrax.fastsaver.io/dl?id=abc&exp=123&sig=def';

export function factsItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: VIDEO_ID,
    title: 'Me at the zoo',
    duration: 19,
    isLive: false,
    isPrivate: false,
    status: 'OK',
    type: 'video',
    streamingData: {
      formats: [{ height: 360, width: 640, contentLength: '1000000', mimeType: 'video/mp4' }],
      adaptiveFormats: [
        { height: 720, width: 1280, contentLength: '5000000', mimeType: 'video/mp4' },
        { height: 1080, width: 1920, contentLength: '9000000', mimeType: 'video/mp4' },
        { mimeType: 'audio/mp4', contentLength: '300000' },
      ],
    },
    ...overrides,
  };
}

export function linkItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    inputUrl: WATCH_URL,
    platform: 'youtube',
    format: '720p',
    ok: true,
    video_id: VIDEO_ID,
    duration: null,
    filename: 'Me at the zoo (720p, h264).mp4',
    download_url: LINK_URL,
    ...overrides,
  };
}

export function jsonResponse(body: unknown, status = 201): Response {
  return new Response(JSON.stringify(body), { status });
}
