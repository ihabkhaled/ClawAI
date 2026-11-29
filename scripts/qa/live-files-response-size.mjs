#!/usr/bin/env node
// Live proof (2026-11-29): file uploads, the list and a single file never send the file's bytes or
// extracted text back to the browser, at 5, 30, 40 and 50 MB (uploaded in chunks like the app).
// Local dev stack only; deletes everything it creates.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-files-response-size.mjs
const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const SIZES_MB = (process.env.LIVE_QA_SIZES_MB ?? '5,30,40,50').split(',').map(Number);
const CHUNK_BYTES = 2 * 1024 * 1024;
// A response carrying a file would be megabytes; a page of metadata is far below this.
const LIMIT_BYTES = 200 * 1024;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const call = async (method, path, token, body) => {
  const started = Date.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, data, bytes: Buffer.byteLength(text), ms: Date.now() - started };
};
const noPayload = (row) => row !== undefined && !('content' in row) && !('extractedText' in row);
const size = (r) => `HTTP ${r.status}, ${(r.bytes / 1024).toFixed(1)} KB, ${r.ms} ms`;

const login = await call('POST', '/auth/login', null, {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const token = login.data?.tokens?.accessToken;
if (!token) throw new Error(`login failed ${login.status}`);

const upload = async (name, bytes) => {
  const totalChunks = Math.ceil(bytes.length / CHUNK_BYTES);
  const init = await call('POST', '/files/upload/chunked/init', token, {
    filename: name,
    mimeType: 'text/plain',
    sizeBytes: bytes.length,
    totalChunks,
  });
  const uploadId = init.data?.uploadId;
  if (!uploadId) throw new Error(`init failed ${init.status} ${init.data?.code ?? ''}`);
  for (let index = 0; index < totalChunks; index += 1) {
    const chunk = bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
    const sent = await call('POST', `/files/upload/chunked/${uploadId}/chunks/${index}`, token, {
      content: chunk.toString('base64'),
    });
    if (sent.status >= 300) throw new Error(`chunk ${index} failed ${sent.status}`);
  }
  return call('POST', `/files/upload/chunked/${uploadId}/complete`, token);
};

const created = [];
try {
  for (const megabytes of SIZES_MB) {
    const length = megabytes * 1024 * 1024;
    const line = `QA ${megabytes} MB: the bridge report line about safety inspections.\n`;
    const bytes = Buffer.from(line.repeat(Math.ceil(length / line.length))).subarray(0, length);
    const done = await upload(`qa-size-${megabytes}mb-${Date.now()}.txt`, bytes);
    const id = done.data?.id;
    check(
      `${megabytes} MB upload answers with metadata only`,
      Boolean(id) && noPayload(done.data) && done.bytes < LIMIT_BYTES,
      size(done),
    );
    if (!id) continue;
    created.push({ id, megabytes, bytes });
  }
  await new Promise((resolve) => setTimeout(resolve, 8000));
  const list = await call('GET', '/files?page=1&limit=20', token);
  const rows = list.data?.data ?? [];
  check(
    `the list holding ${SIZES_MB.join('+')} MB files is metadata only`,
    created.every((file) => rows.some((row) => row.id === file.id)) &&
      rows.every(noPayload) &&
      list.bytes < LIMIT_BYTES,
    size(list),
  );
  for (const file of created) {
    const one = await call('GET', `/files/${file.id}`, token);
    check(
      `${file.megabytes} MB file details (what a chat tile asks) are metadata only`,
      noPayload(one.data) && !('chunks' in (one.data ?? {})) && one.bytes < LIMIT_BYTES,
      size(one),
    );
    // The "view text" dialog: the server cuts a huge file's text and says so.
    const chunks = await call('GET', `/files/${file.id}/chunks`, token);
    check(
      `${file.megabytes} MB text viewer gets a bounded preview marked as cut`,
      chunks.bytes < 1024 * 1024 && chunks.data?.at(-1)?.truncated === true,
      size(chunks),
    );
  }
  const biggest = created.at(-1);
  if (biggest) {
    const download = await fetch(`${BASE}/files/download/${biggest.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const got = Buffer.from(await download.arrayBuffer());
    check(`download of the ${biggest.megabytes} MB file is exact`, got.equals(biggest.bytes));
  }
} finally {
  for (const file of created) {
    const removed = await call('DELETE', `/files/${file.id}`, token);
    check(
      `${file.megabytes} MB delete answers with no bytes`,
      removed.status === 200 && noPayload(removed.data) && removed.bytes < LIMIT_BYTES,
      size(removed),
    );
  }
}
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
