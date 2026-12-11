import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { transcriptionResolution } from '../../constants/transcription-outbound.constants';
import { unansweredReasonOf } from '../../utilities/transcription-unanswered.utility';
import { transcribeWithGemini } from '../gemini-transcription.adapter';
import { transcribeWithOpenAi } from '../openai-transcription.adapter';

/**
 * ADR-245 / TD-047: the recording and the API key go to a base URL an administrator typed into a
 * connector. Real shared client, real sockets; only DNS is faked.
 */
const MACHINE = '127.0.0.1';
const NAME = 'connector-base.example.com';

const seen: string[] = [];
let server: http.Server;
let base = '';

beforeAll(async () => {
  server = http.createServer((request, reply) => {
    request.resume();
    request.on('end', () => {
      seen.push(`${request.method ?? ''} ${request.url ?? ''}`);
      reply.writeHead(200, { 'content-type': 'application/json' });
      reply.end(
        JSON.stringify({
          text: 'hello',
          candidates: [{ content: { parts: [{ text: 'hello' }] }, finishReason: 'STOP' }],
        }),
      );
    });
  });
  await new Promise<void>((done) => {
    server.listen(0, MACHINE, () => done());
  });
  base = `http://${NAME}:${String((server.address() as AddressInfo).port)}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  seen.length = 0;
});

afterEach(() => {
  transcriptionResolution.resolve = undefined;
});

const ADAPTERS = [
  {
    name: 'OpenAI',
    path: 'POST /v1/audio/transcriptions',
    run: () => transcribeWithOpenAi(`${base}/v1`, 'k', 'YmFzZTY0', 'audio/mpeg', 'whisper-1'),
  },
  {
    name: 'Gemini',
    path: 'POST /v1beta/models/gemini-2.5-flash:generateContent',
    run: () =>
      transcribeWithGemini(`${base}/v1beta`, 'k', 'YmFzZTY0', 'audio/wav', 'gemini-2.5-flash'),
  },
];

describe.each(ADAPTERS)('$name transcription: the connector base is pinned', ({ path, run }) => {
  it('reaches a private base an administrator chose', async () => {
    transcriptionResolution.resolve = async () => [MACHINE];

    await expect(run()).resolves.toMatchObject({ text: 'hello' });
    expect(seen).toEqual([path]);
  });

  it('sends nothing to a base resolving to cloud metadata, and books no provider cost', async () => {
    transcriptionResolution.resolve = async () => ['169.254.169.254'];

    const error: unknown = await run().then(
      () => null,
      (failure: unknown) => failure,
    );

    expect(error).toMatchObject({ message: expect.stringMatching(/metadata/) });
    expect(unansweredReasonOf(error)).toBeNull();
    expect(seen).toEqual([]);
  });

  it('books no provider cost for a base that does not resolve', async () => {
    transcriptionResolution.resolve = async () => [];

    const error: unknown = await run().then(
      () => null,
      (failure: unknown) => failure,
    );

    expect(error).toMatchObject({ code: 'ENOTFOUND' });
    expect(unansweredReasonOf(error)).toBeNull();
  });
});
