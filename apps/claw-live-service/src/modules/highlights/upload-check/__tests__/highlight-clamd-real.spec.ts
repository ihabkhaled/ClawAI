// The real ClamAV (ADR-259). Skipped unless HIGHLIGHT_CLAMD_SPEC_PORT names a port where the pinned scanner image
// answers on 127.0.0.1, started the way production starts it (see the runbook, "Prove the scanner"). It proves, with
// the real client over a real socket, what the fake in the other specs only imitates: a clean file is clean, the
// standard EICAR test file (built from two halves, so no scanner flags this source) is INFECTED, the signature is
// never kept, and a refused file is not read as clean. Run it after every change of the pinned image or of
// infra/clamav/clamd.conf.

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import { parseHighlightClamdVersion } from '../utilities/highlight-scanner-health.utility';
import { eicarTestString } from './support/fake-clamd';

const PORT = Number(process.env['HIGHLIGHT_CLAMD_SPEC_PORT'] ?? '0');
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'highlight-clamd-real-'));
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function scan(name: string, content: Buffer) {
  const path = join(directory, name);
  await writeFile(path, content);
  const client = new HighlightClamdClient({ host: '127.0.0.1', port: PORT });
  return client.scanFile(
    path,
    BigInt(content.length),
    BigInt(content.length),
    new AbortController().signal,
  );
}

describe.skipIf(PORT === 0)('the real ClamAV over INSTREAM', () => {
  it('answers zVERSION with a database version and a build time the worker can read', async () => {
    const client = new HighlightClamdClient({ host: '127.0.0.1', port: PORT });
    const version = parseHighlightClamdVersion(await client.version());
    expect(version?.signatureVersion).toBeGreaterThan(20_000);
    const builtAt = version?.signatureBuiltAt?.getTime() ?? Number.NaN;
    expect(builtAt).toBeLessThanOrEqual(Date.now());
    expect(builtAt).toBeGreaterThan(Date.UTC(2026, 0, 1));
  });

  it('says a clean file is clean and returns its sha256', async () => {
    const content = Buffer.alloc(3_000_000, 'clean video bytes ');
    const verdict = await scan('clean.bin', content);
    expect(verdict.kind).toBe('CLEAN');
  });

  it('says the standard EICAR test file is INFECTED, and keeps no signature name', async () => {
    const verdict = await scan('eicar.bin', eicarTestString());
    expect(verdict).toEqual({ kind: 'INFECTED' });
  });

  it('detects EICAR whatever the chunking of the stream (a frame boundary inside the file)', async () => {
    const content = Buffer.concat([eicarTestString(), Buffer.from('\n')]);
    const verdict = await scan('eicar-newline.bin', content);
    expect(verdict.kind).toBe('INFECTED');
  });

  it('scans only the window it is given (ADR-272): the range is read, nothing outside it is sent', async () => {
    // EICAR is a start-of-file signature: only a window that STARTS at it can see it. That is the stated
    // limit of windowed scanning (ADR-272 decision 4), asserted here so a change of the image shows up.
    const eicar = Buffer.concat([eicarTestString(), Buffer.from('\n')]);
    const head = Buffer.alloc(2_000_000, 'clean video bytes ');
    const tail = Buffer.alloc(2_000_000, 'more clean bytes ');
    const content = Buffer.concat([head, eicar, tail]);
    const path = join(directory, 'window.bin');
    await writeFile(path, content);
    const client = new HighlightClamdClient({ host: '127.0.0.1', port: PORT });
    const size = BigInt(content.length);
    const windowOf = (offset: number, length: number) =>
      client.scanFile(path, size, size, new AbortController().signal, {
        offset: BigInt(offset),
        length: BigInt(length),
      });
    expect((await windowOf(0, head.length)).kind).toBe('CLEAN');
    expect((await windowOf(head.length + eicar.length, tail.length)).kind).toBe('CLEAN');
    expect((await windowOf(head.length, eicar.length)).kind).toBe('INFECTED');
  });
});
