// The byte cap of the scan-only endpoint is copied into every caller that pre-checks it. A copy that is larger
// than the endpoint's own cap lets a body through that file-service then answers 413, and a smaller one refuses
// what could have been scanned: the three must be equal (rule 73, ADR-262).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const ROOT = new URL('../../', import.meta.url);

async function numberOf(path, name) {
  const source = await readFile(new URL(path, ROOT), 'utf8');
  const match = new RegExp(String.raw`export const ${name}\s*=\s*([0-9_]+)`, 'u').exec(source);
  assert.ok(match, `${name} not found in ${path}`);
  return Number((match[1] ?? '').replaceAll('_', ''));
}

test('every caller of the scan-only endpoint pre-checks the same cap as the endpoint', async () => {
  const endpoint = await numberOf(
    'apps/claw-file-service/src/modules/files/constants/byte-scan.constants.ts',
    'SCAN_ONLY_MAX_DECODED_BYTES',
  );
  for (const path of [
    'apps/claw-live-service/src/modules/file-scan/constants/file-scan.constants.ts',
    'apps/claw-workspace-service/src/common/constants/file-scan-client.constants.ts',
  ]) {
    assert.equal(
      await numberOf(path, 'FILE_SCAN_MAX_BYTES'),
      endpoint,
      `${path} must equal ${endpoint}`,
    );
  }
});

// The STREAM scan (ADR-262 addendum): Live copies file-service's stream cap, and yt-dlp is told not to download a
// recording above it (a larger one would be downloaded in full to be refused).
test('Live pre-checks the stream cap file-service enforces, and yt-dlp stops at or below it', async () => {
  const endpoint = await numberOf(
    'apps/claw-file-service/src/modules/files/constants/scan-stream.constants.ts',
    'SCAN_STREAM_MAX_BYTES',
  );
  assert.equal(
    await numberOf(
      'apps/claw-live-service/src/modules/file-scan/constants/file-scan.constants.ts',
      'FILE_SCAN_STREAM_MAX_BYTES',
    ),
    endpoint,
    `Live's FILE_SCAN_STREAM_MAX_BYTES must equal ${endpoint}`,
  );
  const recorded = await readFile(
    new URL(
      'apps/claw-live-service/src/modules/sources/constants/recorded-video.constants.ts',
      ROOT,
    ),
    'utf8',
  );
  const match = /export const YTDLP_RECORDED_MAX_FILESIZE = '(\d+)M'/u.exec(recorded);
  assert.ok(match, 'YTDLP_RECORDED_MAX_FILESIZE (whole mebibytes, e.g. 1500M) not found');
  const bytes = Number(match[1]) * 1024 * 1024;
  assert.ok(
    bytes <= endpoint,
    `yt-dlp --max-filesize ${match[1]}M (${bytes} bytes) is above the stream cap ${endpoint}`,
  );
});
