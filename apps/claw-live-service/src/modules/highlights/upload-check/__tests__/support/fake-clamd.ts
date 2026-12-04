// A fake clamd for the specs: the real wire protocol (zINSTREAM, length-prefixed frames, a zero frame, one
// NUL-ended reply line) over a real TCP socket on 127.0.0.1. Nothing is mocked in the client under test.

import { createServer, type Server, type Socket } from 'node:net';

export enum FakeClamdMode {
  /**
   * Every stream is clean, unless it holds the fake's own marker (`fakeVirusMarker`), or IS the EICAR test file
   * (the whole stream, optionally with a trailing newline). This is NOT what real ClamAV does with a video: real
   * clamd answers "OK" for EICAR inside an MP4, so no spec may claim "EICAR in a video is refused" on this fake's
   * word; `highlight-clamd-real.spec.ts` against the real image is the proof of real detection.
   */
  SCAN = 'SCAN',
  /** Answers every stream with a scan-limit "FOUND" (what real clamd says for a file over its limits). */
  LIMITS_FOUND = 'LIMITS_FOUND',
  /** Never answers: the idle timeout of the client must fire. */
  SILENT = 'SILENT',
  /** Silent for `delayMs` after the whole stream, then the SCAN verdict: what real clamd does while it scans. */
  DELAYED = 'DELAYED',
  /** Takes the command and then stops reading: the sender stalls, so the idle timeout must fire. */
  STALL = 'STALL',
  /** Answers with its own limit error after `limitBytes` and closes (a stream above StreamMaxLength). */
  LIMIT = 'LIMIT',
  /** Closes the socket as soon as the command arrives, with no reply. */
  HANG_UP = 'HANG_UP',
  /** Answers with something that is not a verdict. */
  GARBAGE = 'GARBAGE',
  /** Answers a huge line. */
  LONG_REPLY = 'LONG_REPLY',
}

/**
 * The standard EICAR antivirus test string, built from two halves so no scanner flags this source file.
 * It is not malware; every engine detects it on purpose.
 */
export function eicarTestString(): Buffer {
  const first = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$';
  const second = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
  return Buffer.from(first + second, 'latin1');
}

/**
 * The fake scanner's own virus: any stream containing these bytes is "infected". Deliberately not the EICAR string,
 * so a spec cannot be read as a claim about real ClamAV's behaviour.
 */
export function fakeVirusMarker(): Buffer {
  return Buffer.from('CLAW-FAKE-CLAMD-VIRUS-MARKER-0001', 'latin1');
}

export type FakeClamd = {
  port: number;
  mode: FakeClamdMode;
  /** Bytes of the last stream, as received. */
  received: Buffer[];
  connections: number;
  limitBytes: number;
  delayMs: number;
  /** What `zVERSION` is answered with (every mode but the silent and the huge one). */
  versionReply: string;
  close: () => Promise<void>;
};

export async function startFakeClamd(mode = FakeClamdMode.SCAN): Promise<FakeClamd> {
  const sockets = new Set<Socket>();
  const state: FakeClamd = {
    port: 0,
    mode,
    received: [],
    connections: 0,
    limitBytes: 1024,
    delayMs: 0,
    versionReply: 'ClamAV 1.5.5/27840/Wed Dec  2 08:23:05 2026\0',
    close: () => Promise.resolve(),
  };
  const server: Server = createServer((socket) => {
    state.connections += 1;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => null);
    serve(socket, state);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.port = (server.address() as { port: number }).port;
  state.close = () =>
    new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    });
  return state;
}

function serve(socket: Socket, state: FakeClamd): void {
  let buffer = Buffer.alloc(0);
  let commanded = false;
  let streamed = 0;
  const chunks: Buffer[] = [];
  state.received = chunks;
  socket.on('data', (data: Buffer) => {
    buffer = Buffer.concat([buffer, data]);
    if (!commanded) {
      const end = buffer.indexOf(0);
      if (end < 0) return;
      commanded = true;
      if (buffer.subarray(0, end).toString('latin1') === 'zVERSION') {
        answerVersion(socket, state);
        return;
      }
      buffer = buffer.subarray(end + 1);
      if (state.mode === FakeClamdMode.HANG_UP) {
        socket.destroy();
        return;
      }
      if (state.mode === FakeClamdMode.STALL) {
        socket.pause();
        return;
      }
    }
    for (;;) {
      if (buffer.length < 4) return;
      const length = buffer.readUInt32BE(0);
      if (length === 0) {
        reply(socket, state, Buffer.concat(chunks));
        return;
      }
      if (buffer.length < 4 + length) return;
      chunks.push(Buffer.from(buffer.subarray(4, 4 + length)));
      streamed += length;
      buffer = buffer.subarray(4 + length);
      if (state.mode === FakeClamdMode.LIMIT && streamed > state.limitBytes) {
        socket.end('INSTREAM size limit exceeded. ERROR\0');
        return;
      }
    }
  });
}

function answerVersion(socket: Socket, state: FakeClamd): void {
  if (state.mode === FakeClamdMode.SILENT) return;
  socket.end(
    state.mode === FakeClamdMode.LONG_REPLY ? `${'x'.repeat(5000)}\0` : state.versionReply,
  );
}

function reply(socket: Socket, state: FakeClamd, content: Buffer): void {
  switch (state.mode) {
    case FakeClamdMode.SILENT:
      return;
    case FakeClamdMode.DELAYED:
      setTimeout(() => socket.end(verdictOf(content)), state.delayMs);
      return;
    case FakeClamdMode.GARBAGE:
      socket.end('hello there\0');
      return;
    case FakeClamdMode.LONG_REPLY:
      socket.end(`${'x'.repeat(5000)}\0`);
      return;
    case FakeClamdMode.LIMITS_FOUND:
      socket.end('stream: Heuristics.Limits.Exceeded.MaxScanTime FOUND\0');
      return;
    default:
      socket.end(verdictOf(content));
  }
}

/** The whole stream is the EICAR file (a trailing line end allowed), as real ClamAV needs; or it holds the fake's marker. */
function verdictOf(content: Buffer): string {
  const eicar = eicarTestString();
  const wholeFile =
    content.equals(eicar) ||
    content.equals(Buffer.concat([eicar, Buffer.from(String.fromCharCode(10))]));
  if (wholeFile) return 'stream: Eicar-Test-Signature FOUND\0';
  return content.includes(fakeVirusMarker())
    ? 'stream: Claw.Fake.Virus.Marker FOUND\0'
    : 'stream: OK\0';
}
