import type { TextReply } from './provider-reply.types';

/** A 200 answer whose body is a new stream on every read, so one mock serves several calls. */
export const textReply = (text: string): TextReply => ({
  ok: true,
  status: 200,
  get body(): ReadableStream<Uint8Array> | null {
    return new Response(text).body;
  },
});

export const jsonReply = (value: unknown): TextReply => textReply(JSON.stringify(value));
