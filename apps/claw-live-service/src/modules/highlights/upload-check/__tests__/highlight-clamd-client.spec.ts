// The clamd client (ADR-259) against a fake clamd on a real socket: clean, infected (the fake's own virus marker; real
// EICAR detection is proven only by highlight-clamd-real.spec.ts), a scanner that does not answer, one that refuses the connection, one that has a smaller
// limit than the file, garbage, and a file that is not what was sized. The client holds no shell and no process.

import { createHash } from 'node:crypto';
import { mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import { HighlightClamdFailure } from '../constants/highlight-upload-check.constants';
import { HighlightClamdError } from '../errors/highlight-clamd.error';
import { HighlightClamdReply } from '../enums/highlight-clamd-reply.enum';
import { parseHighlightClamdReply } from '../utilities/highlight-clamd-reply.utility';
import {
  type FakeClamd,
  FakeClamdMode,
  fakeVirusMarker,
  startFakeClamd,
} from './support/fake-clamd';
import { highlightClamdVerdictWaitMs } from '../utilities/highlight-clamd-wait.utility';

let directory: string;
let server: FakeClamd | undefined;
const signal = (): AbortSignal => new AbortController().signal;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'highlight-clamd-'));
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(directory, { recursive: true, force: true });
});

async function fileOf(content: Buffer): Promise<string> {
  const path = join(directory, 'source.bin');
  await writeFile(path, content);
  return path;
}

async function client(
  mode: FakeClamdMode,
  timeouts: { idleTimeoutMs?: number; sendTimeoutMs?: number; verdictTimeoutMs?: number } = {},
): Promise<HighlightClamdClient> {
  server = await startFakeClamd(mode);
  return new HighlightClamdClient({ host: '127.0.0.1', port: server.port, ...timeouts });
}

async function failureOf(work: Promise<unknown>): Promise<HighlightClamdFailure | 'OTHER'> {
  try {
    await work;
    return 'OTHER';
  } catch (error: unknown) {
    return error instanceof HighlightClamdError ? error.failure : 'OTHER';
  }
}

describe('a clean file', () => {
  it('streams the whole file in frames and returns clean with the same pass sha256', async () => {
    const content = Buffer.concat([Buffer.alloc(700_000, 'a'), Buffer.alloc(300_001, 'b')]);
    const scanner = await client(FakeClamdMode.SCAN);
    const verdict = await scanner.scanFile(
      await fileOf(content),
      BigInt(content.length),
      BigInt(content.length),
      signal(),
    );
    expect(verdict).toEqual({
      kind: 'CLEAN',
      sha256: createHash('sha256').update(content).digest('hex'),
      bytes: BigInt(content.length),
    });
    // The scanner received every byte, in order, in more than one frame.
    expect(Buffer.concat(server?.received ?? []).equals(content)).toBe(true);
    expect(server?.received.length).toBeGreaterThan(1);
  });
});

describe('an infected file', () => {
  it('is INFECTED, and the signature name never leaves the client', async () => {
    const content = Buffer.concat([
      Buffer.alloc(5000, 'v'),
      fakeVirusMarker(),
      Buffer.alloc(5000, 'v'),
    ]);
    const scanner = await client(FakeClamdMode.SCAN);
    const verdict = await scanner.scanFile(
      await fileOf(content),
      BigInt(content.length),
      BigInt(content.length),
      signal(),
    );
    expect(verdict).toEqual({ kind: 'INFECTED' });
    expect(JSON.stringify(verdict)).not.toMatch(/claw.fake|marker/iu);
  });
});

describe('a scanner that gives no verdict (all of these fail closed)', () => {
  it('a refused connection is UNREACHABLE', async () => {
    const dead = await startFakeClamd();
    const { port } = dead;
    await dead.close();
    const scanner = new HighlightClamdClient({ host: '127.0.0.1', port });
    const content = Buffer.alloc(100, 'x');
    expect(await failureOf(scanner.scanFile(await fileOf(content), 100n, 100n, signal()))).toBe(
      HighlightClamdFailure.UNREACHABLE,
    );
  });

  it('a scanner that never answers is a TIMEOUT after the verdict wait, not a hang', async () => {
    const scanner = await client(FakeClamdMode.SILENT, { verdictTimeoutMs: 150 });
    const content = Buffer.alloc(2000, 'x');
    const started = Date.now();
    expect(await failureOf(scanner.scanFile(await fileOf(content), 2000n, 2000n, signal()))).toBe(
      HighlightClamdFailure.TIMEOUT,
    );
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('waits for the verdict past the idle timeout: clamd is silent while it scans', async () => {
    const scanner = await client(FakeClamdMode.DELAYED, {
      idleTimeoutMs: 100,
      sendTimeoutMs: 200,
    });
    server!.delayMs = 600;
    const content = Buffer.alloc(2000, 'x');
    const verdict = await scanner.scanFile(await fileOf(content), 2000n, 2000n, signal());
    expect(verdict.kind).toBe('CLEAN');
  });

  it('a verdict later than the verdict wait is a TIMEOUT, never a pass', async () => {
    const scanner = await client(FakeClamdMode.DELAYED, { verdictTimeoutMs: 100 });
    server!.delayMs = 600;
    const content = Buffer.alloc(2000, 'x');
    expect(await failureOf(scanner.scanFile(await fileOf(content), 2000n, 2000n, signal()))).toBe(
      HighlightClamdFailure.TIMEOUT,
    );
  });

  it('keeps the idle timeout while the bytes are being sent', async () => {
    const scanner = await client(FakeClamdMode.STALL, {
      idleTimeoutMs: 200,
      sendTimeoutMs: 20_000,
      verdictTimeoutMs: 20_000,
    });
    const size = 64 * 1024 * 1024;
    const path = await fileOf(Buffer.alloc(0));
    await truncate(path, size);
    const started = Date.now();
    expect(await failureOf(scanner.scanFile(path, BigInt(size), BigInt(size), signal()))).toBe(
      HighlightClamdFailure.TIMEOUT,
    );
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('bounds the sending phase as a whole', async () => {
    const scanner = await client(FakeClamdMode.STALL, {
      sendTimeoutMs: 150,
      idleTimeoutMs: 60_000,
    });
    const size = 64 * 1024 * 1024;
    const path = await fileOf(Buffer.alloc(0));
    await truncate(path, size);
    expect(await failureOf(scanner.scanFile(path, BigInt(size), BigInt(size), signal()))).toBe(
      HighlightClamdFailure.TIMEOUT,
    );
  });

  it('a scanner that hangs up with no reply is UNREACHABLE', async () => {
    const scanner = await client(FakeClamdMode.HANG_UP);
    const content = Buffer.alloc(2_000_000, 'x');
    expect(
      await failureOf(
        scanner.scanFile(
          await fileOf(content),
          BigInt(content.length),
          BigInt(content.length),
          signal(),
        ),
      ),
    ).toBe(HighlightClamdFailure.UNREACHABLE);
  });

  it('a scanner whose own stream limit is smaller than the file answers an error: no verdict', async () => {
    const scanner = await client(FakeClamdMode.LIMIT);
    const content = Buffer.alloc(3_000_000, 'x');
    const failure = await failureOf(
      scanner.scanFile(
        await fileOf(content),
        BigInt(content.length),
        BigInt(content.length),
        signal(),
      ),
    );
    // Whether the error line or the closed socket reaches the client first depends on timing; either way there
    // is no verdict, which the caller treats as "unavailable" and never as clean.
    expect([HighlightClamdFailure.PROTOCOL, HighlightClamdFailure.UNREACHABLE]).toContain(failure);
  });

  it('an answer that is not one of the two known lines is PROTOCOL, never clean', async () => {
    const scanner = await client(FakeClamdMode.GARBAGE);
    const content = Buffer.alloc(100, 'x');
    expect(await failureOf(scanner.scanFile(await fileOf(content), 100n, 100n, signal()))).toBe(
      HighlightClamdFailure.PROTOCOL,
    );
  });

  it('an answer longer than the cap is PROTOCOL', async () => {
    const scanner = await client(FakeClamdMode.LONG_REPLY);
    const content = Buffer.alloc(100, 'x');
    expect(await failureOf(scanner.scanFile(await fileOf(content), 100n, 100n, signal()))).toBe(
      HighlightClamdFailure.PROTOCOL,
    );
  });
});

describe('a file that is not what was sized', () => {
  it('above the cap is OVERSIZE before a single byte is sent', async () => {
    const scanner = await client(FakeClamdMode.SCAN);
    const content = Buffer.alloc(2048, 'x');
    expect(await failureOf(scanner.scanFile(await fileOf(content), 2048n, 2047n, signal()))).toBe(
      HighlightClamdFailure.OVERSIZE,
    );
    expect(server?.connections).toBe(0);
  });

  it('with another size than the row recorded is FILE, and nothing is sent', async () => {
    const scanner = await client(FakeClamdMode.SCAN);
    const path = await fileOf(Buffer.alloc(2048, 'x'));
    expect(await failureOf(scanner.scanFile(path, 4096n, 8192n, signal()))).toBe(
      HighlightClamdFailure.FILE,
    );
    expect(server?.connections).toBe(0);
  });

  it('that is missing is FILE', async () => {
    const scanner = await client(FakeClamdMode.SCAN);
    expect(await failureOf(scanner.scanFile(join(directory, 'gone.bin'), 10n, 10n, signal()))).toBe(
      HighlightClamdFailure.FILE,
    );
  });

  it('that is a link is never followed', async () => {
    const scanner = await client(FakeClamdMode.SCAN);
    const target = await fileOf(Buffer.alloc(100, 'x'));
    const link = join(directory, 'link.bin');
    try {
      await symlink(target, link);
    } catch {
      return; // creating a link needs a privilege on Windows
    }
    expect(await failureOf(scanner.scanFile(link, 100n, 100n, signal()))).toBe(
      HighlightClamdFailure.FILE,
    );
    expect(server?.connections).toBe(0);
  });

  it('that is shorter on disk than sized is FILE (a truncated file is never scanned as whole)', async () => {
    const scanner = await client(FakeClamdMode.SCAN);
    const path = await fileOf(Buffer.alloc(4096, 'x'));
    await truncate(path, 1000);
    expect(await failureOf(scanner.scanFile(path, 4096n, 4096n, signal()))).toBe(
      HighlightClamdFailure.FILE,
    );
  });
});

describe('abort', () => {
  it('stops the scan with the abort reason, not a category', async () => {
    const scanner = await client(FakeClamdMode.SILENT);
    const controller = new AbortController();
    const content = Buffer.alloc(2000, 'x');
    const work = scanner.scanFile(await fileOf(content), 2000n, 2000n, controller.signal);
    setTimeout(() => controller.abort(new Error('shutdown')), 50);
    await expect(work).rejects.toThrow('shutdown');
  });
});

describe('the reply parser', () => {
  it.each([
    ['stream: OK\0', HighlightClamdReply.CLEAN],
    ['stream: OK', HighlightClamdReply.CLEAN],
    ['stream: Win.Test.EICAR_HDB-1 FOUND\0', HighlightClamdReply.INFECTED],
    ['stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND', HighlightClamdReply.LIMIT_EXCEEDED],
    ['stream: Heuristics.Limits.Exceeded.MaxScanTime FOUND', HighlightClamdReply.LIMIT_EXCEEDED],
    ['stream: Heuristics.Limits.Exceeded.MaxRecursion FOUND', HighlightClamdReply.LIMIT_EXCEEDED],
    ['stream: Heuristics.Encrypted.PDF FOUND', HighlightClamdReply.INFECTED],
    ['stream: Eicar.Heuristics.Limits.Exceeded FOUND', HighlightClamdReply.INFECTED],
    ['INSTREAM size limit exceeded. ERROR\0', HighlightClamdReply.NO_VERDICT],
    ['stream: OK and more', HighlightClamdReply.NO_VERDICT],
    ['OK', HighlightClamdReply.NO_VERDICT],
    ['', HighlightClamdReply.NO_VERDICT],
    ['stream: FOUND', HighlightClamdReply.NO_VERDICT],
    ['stream: OK\nstream: x FOUND', HighlightClamdReply.NO_VERDICT],
  ])('reads %j as %s', (raw, expected) => {
    expect(parseHighlightClamdReply(raw)).toBe(expected);
  });
});

describe('how long the verdict is waited for', () => {
  const MIB = 1024n * 1024n;

  it('grows with the bytes sent, from a base that is far above the idle timeout', () => {
    expect(highlightClamdVerdictWaitMs(0n)).toBe(120_000);
    expect(highlightClamdVerdictWaitMs(1536n * MIB)).toBe(120_000 + 768_000);
  });

  it('is always bounded: the largest stream waits under 20 minutes', () => {
    expect(highlightClamdVerdictWaitMs(2_147_483_645n)).toBeLessThan(20 * 60_000);
  });
});
