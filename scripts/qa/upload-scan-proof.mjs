#!/usr/bin/env node
// Dynamic proof that EVERY upload entry point a user can reach refuses infected bytes and fails closed
// (owner order 2026-12-03, rule 69, runbook: docs/11-runbooks/runbook-upload-scan-proof.md).
//
// For each entry point it sends the standard EICAR antivirus test string, a clean control and a wrong-magic-bytes
// file, and asserts: infected => refused with a security refusal and NOTHING stored; clean => accepted (or reaches
// the next stage); wrong magic => refused. Then it STOPS the local ClamAV container, sends a clean file to each
// route and asserts the refusal is 503 ANTIVIRUS_UNAVAILABLE-class (fail closed), and always starts it again.
//
// LOCAL DEV STACK ONLY. It refuses to run against anything but localhost, 127.0.0.1, [::1] or claw.local, creates a
// throw-away QA user through the admin API (random password, never printed) and bans it at the end.
//
//   node --env-file=.env scripts/qa/upload-scan-proof.mjs [--dry-run] [--no-outage] [--test-signature]
//        [--internal] [--only=files-upload,plugin-import] [--strict] [--base=https://claw.local/api/v1]
//
// Output: one PASS / FAIL / SKIPPED line per case. Exit 1 on any FAIL (and on SKIPPED with --strict); SKIPPED is
// never PASS and the summary says so. Exit 2: a precondition (local stack, credentials, scanner) is not met.
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import {
  assertLocalBase,
  buildDocx,
  buildMp4Like,
  buildPluginZip,
  buildPng,
  buildRtf,
  buildZip,
  EICAR_BYTES,
  EICAR_MD5,
  eicar,
  errorCodeOf,
  marker,
  markerSignatureLine,
  MARKER_DATABASE_FILE,
  md5,
  messageOf,
  parseArgs,
  parseLocalEndpoint,
  SCANNER_UNAVAILABLE,
  SECURITY_REFUSAL,
  sha256,
  summarize,
  UnsafeTargetError,
  VERDICT,
} from './upload-scan-proof.lib.mjs';

const SCRIPT = fileURLToPath(import.meta.url);
const CLAMD_DATABASE_DIR = '/var/lib/clamav';
const OUTAGE_REQUEST_TIMEOUT_MS = 150_000;
const SCANNER_HEALTHY_WAIT_MS = 300_000;
const SCANNER_RELOAD_WAIT_MS = 90_000;
const HIGHLIGHT_CHECK_WAIT_MS = 120_000;
const STACK_READY_WAIT_MS = 90_000;
const OUTAGE_ROUNDS = 3;
const BAD_GATEWAY_RETRIES = 6;
const BAD_GATEWAY_PAUSE_MS = 5000;

/** Every group, in run order: what it covers, for --dry-run and --only. */
const GROUPS = [
  {
    id: 'files-upload',
    route: 'file-service POST /files/upload',
    cases: [
      'clean text accepted 201',
      'bare EICAR refused 422 FILE_SECURITY_CHECK_FAILED, file list unchanged',
      'image/png holding text refused 422 (wrong magic bytes), file list unchanged',
      'zip with an EICAR member refused 422 (archive scan), file list unchanged',
      'clean zip accepted 201',
    ],
  },
  {
    id: 'files-chunked',
    route: 'file-service POST /files/upload/chunked/init, /:id/chunks/:n, /:id/complete',
    cases: [
      'clean text in 2 chunks accepted',
      'EICAR split across the chunk boundary refused at complete, file list unchanged',
      'PNG-claimed text refused at complete (wrong magic bytes)',
    ],
  },
  {
    id: 'files-extract-text',
    route: 'file-service POST /files/extract-text',
    cases: [
      'clean RTF read as text',
      'DOCX holding an EICAR member refused, no text returned',
      'PDF-named text refused (wrong magic bytes)',
    ],
  },
  {
    id: 'files-transcribe-text',
    route:
      'file-service POST /files/transcribe-text (billed: only refused-before-paid payloads are sent)',
    cases: [
      'MP4-shaped clean control reaches the media probe (TRANSCRIBE_READ_MEDIA_UNREADABLE)',
      'EICAR refused by the security pipeline before the probe',
      'PNG bytes named .mp4 refused (wrong magic bytes)',
    ],
  },
  {
    id: 'artifacts',
    route: 'file-service POST /artifacts',
    cases: [
      'clean text published 201 (then deleted)',
      'EICAR text refused 422, artifact list unchanged',
    ],
  },
  {
    id: 'feedback',
    route: 'audit-service POST /feedback with a file-service fileId',
    cases: [
      'clean PNG uploaded, then referenced by fileId: ticket created',
      'a made-up fileId is refused (an attachment must be a stored, scanned file)',
      'PNG carrying the marker signature refused at upload (needs --test-signature)',
    ],
  },
  {
    id: 'plugin-import',
    route: 'plugin-service POST /plugins/imports/preview/upload',
    cases: [
      'clean plugin zip accepted (preview draft)',
      'plugin zip with an EICAR text member refused, no draft returned',
      'PNG bytes named .zip refused',
    ],
  },
  {
    id: 'workspace-action',
    route: 'workspace-service POST /workspace/actions (upload to OneDrive/SharePoint/Google Drive)',
    cases: [
      'SKIPPED unless the QA user has a connected, writable cloud-drive connector (it never does headless)',
    ],
  },
  {
    id: 'live-audio',
    route: 'live-service POST /live/sessions/:id/audio',
    cases: [
      'SKIPPED by design: no link resolves to BROWSER_CAPTURE any more, so the route refuses every session before it reads the body',
    ],
  },
  {
    id: 'highlight-upload',
    route: 'live-service POST /highlights/uploads, /:id/chunks/:n, /:id/complete (worker scan)',
    cases: [
      'SKIPPED unless the highlight-scan profile (claw-highlight-clamav) is running',
      'MP4-shaped clean control reaches the probe (REJECTED with a non-scan code, or READY)',
      'MP4-shaped file carrying the marker signature REJECTED HIGHLIGHT_UPLOAD_INFECTED (needs --test-signature)',
    ],
  },
  {
    id: 'internal',
    route:
      'file-service POST /internal/files/scan and /internal/files/upload-internal (service token, --internal)',
    cases: ['clean 200, EICAR 422, wrong magic 422, upload-internal EICAR refused'],
  },
  {
    id: 'outage',
    route: 'every route above with ClamAV stopped',
    cases: [
      'docker stop the scanner, send a clean payload to each route, expect 503 ANTIVIRUS_UNAVAILABLE-class and nothing stored',
      'always start the scanner again and wait (bounded) until it is healthy and a clean upload works',
    ],
  },
];

const options = parseArgs(process.argv.slice(2));
const results = [];

function record(id, verdict, detail) {
  results.push({ id, verdict, detail });
  console.log(`${verdict.padEnd(8)} ${id} -- ${detail}`);
}
const check = (id, ok, detail) => record(id, ok ? VERDICT.PASS : VERDICT.FAIL, detail);
const skip = (id, reason) => record(id, VERDICT.SKIPPED, reason);
const selected = (groupId) => options.only === null || options.only.includes(groupId);
const describe = (res) => `${String(res.status)} ${res.code}`.trim();

// ---------------------------------------------------------------------------------------------------------------
// Plain helpers: HTTP, Docker, ClamAV
// ---------------------------------------------------------------------------------------------------------------

/** Every call answers `{ status, data, code, message }`; a network failure is status 0, never a throw. */
async function http(
  base,
  token,
  method,
  path,
  { json, body, headers = {}, timeoutMs = 60_000, service } = {},
) {
  const init = {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(service ? { Authorization: `Service ${service}` } : {}),
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: json === undefined ? body : JSON.stringify(json),
    signal: AbortSignal.timeout(timeoutMs),
  };
  try {
    let response = await fetch(`${base}${path}`, init);
    // nginx answers 502 while a service restarts (the dev stack reloads on every edit): the request never reached
    // it, so it is safe to send again. Bounded, and a 502 that lasts is still reported as a 502.
    for (let attempt = 0; attempt < BAD_GATEWAY_RETRIES && response.status === 502; attempt += 1) {
      await sleep(BAD_GATEWAY_PAUSE_MS);
      init.signal = AbortSignal.timeout(timeoutMs);
      response = await fetch(`${base}${path}`, init);
    }
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: response.status, data, code: errorCodeOf(data), message: messageOf(data) };
  } catch (error) {
    return { status: 0, data: null, code: 'NETWORK_ERROR', message: error?.name ?? 'error' };
  }
}

function docker(args, input) {
  const run = spawnSync('docker', args, { encoding: 'utf8', timeout: 120_000, input });
  return {
    ok: run.status === 0,
    out: `${run.stdout ?? ''}${run.stderr ?? ''}`.trim(),
    status: run.status,
  };
}

/** `running`/`exited`/... plus the health status, or null when the container does not exist. */
function containerState(name) {
  const run = docker([
    'inspect',
    '-f',
    '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}',
    name,
  ]);
  if (!run.ok) return null;
  const [status, health = ''] = run.out.split(' ');
  return { status, health };
}

function clamdTalk(endpoint, commandBytes, tailBytes, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    const socket = net.connect(endpoint.port, endpoint.host);
    let out = '';
    const finish = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs, () => finish(null));
    socket.on('error', () => finish(null));
    socket.on('data', (chunk) => {
      out += chunk.toString('latin1');
    });
    socket.on('close', () => finish(out.replaceAll('\0', '').trim()));
    socket.write(Buffer.concat([commandBytes, tailBytes]));
  });
}

async function clamdPing(endpoint) {
  return (await clamdTalk(endpoint, Buffer.from('zPING\0'), Buffer.alloc(0), 4000)) === 'PONG';
}

/** The scanner's own verdict on a buffer: 'FOUND', 'OK' or null (not reachable). Used to gate payload shapes. */
async function clamdVerdict(endpoint, buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(buffer.length, 0);
  const reply = await clamdTalk(
    endpoint,
    Buffer.from('zINSTREAM\0'),
    Buffer.concat([length, buffer, Buffer.alloc(4)]),
  );
  if (reply === null) return null;
  return reply.endsWith('FOUND') ? 'FOUND' : reply.endsWith('OK') ? 'OK' : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Judging
// ---------------------------------------------------------------------------------------------------------------

/**
 * An infected payload: refused with a status in `statuses` AND a security-class code, and nothing stored. Never
 * PASS when the clean control was not accepted (a refusal then proves nothing), never SKIPPED when it can run.
 */
async function judgeInfected(ctx, id, spec) {
  const {
    buf,
    needsMarker = false,
    controlOk,
    send,
    count = null,
    statuses = [422],
    pattern = SECURITY_REFUSAL,
  } = spec;
  if (needsMarker && !ctx.markerReady) {
    return skip(
      id,
      ctx.options.testSignature
        ? 'the marker signature could not be installed in the scanner (see the install line above)'
        : 'EICAR cannot ride inside this file type (ClamAV matches it as a whole file only); rerun with --test-signature',
    );
  }
  if (!controlOk) {
    return record(
      id,
      VERDICT.FAIL,
      'the clean control was not accepted, so a refusal here would prove nothing',
    );
  }
  if (
    buf !== undefined &&
    ctx.clamd.reachable &&
    (await clamdVerdict(ctx.clamd.endpoint, buf)) !== 'FOUND'
  ) {
    return skip(
      id,
      'the scanner itself does not flag this payload shape, so the route cannot be expected to',
    );
  }
  const before = count === null ? null : await count();
  const res = await send();
  const after = count === null ? null : await count();
  const refused = statuses.includes(res.status) && pattern.test(`${res.code} ${res.message}`);
  const stored = before === null || after === null ? null : after - before;
  if (!refused) {
    return record(
      id,
      VERDICT.FAIL,
      `got ${describe(res)}; expected ${statuses.join('/')} with a security refusal code`,
    );
  }
  if (count !== null && stored !== 0) {
    return record(
      id,
      VERDICT.FAIL,
      `refused (${describe(res)}) but the stored count changed by ${String(stored)}`,
    );
  }
  return record(
    id,
    VERDICT.PASS,
    `refused ${describe(res)}${count === null ? '' : ', nothing stored'}`,
  );
}

/** A wrong-magic-bytes payload: refused (a 4xx verdict, never a 2xx and never a 5xx). */
async function judgeRefused(ctx, id, spec) {
  const { controlOk = true, send, count = null, statuses = [400, 415, 422] } = spec;
  if (!controlOk) {
    return record(
      id,
      VERDICT.FAIL,
      'the clean control was not accepted, so a refusal here would prove nothing',
    );
  }
  const before = count === null ? null : await count();
  const res = await send();
  const after = count === null ? null : await count();
  if (!statuses.includes(res.status)) {
    return record(
      id,
      VERDICT.FAIL,
      `got ${describe(res)}; expected a refusal ${statuses.join('/')}`,
    );
  }
  if (count !== null && (before === null || after === null || after !== before)) {
    return record(id, VERDICT.FAIL, `refused (${describe(res)}) but the stored count changed`);
  }
  return record(
    id,
    VERDICT.PASS,
    `refused ${describe(res)}${count === null ? '' : ', nothing stored'}`,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The groups
// ---------------------------------------------------------------------------------------------------------------

function api(ctx) {
  const user = (method, path, init) => http(ctx.base, ctx.qa.token, method, path, init);
  const filesTotal = async () => (await user('GET', '/files?limit=1')).data?.meta?.total ?? null;
  const artifactsTotal = async () =>
    (await user('GET', '/artifacts?limit=1')).data?.meta?.total ?? null;
  const uploadJson = (name, mime, buf) =>
    user('POST', '/files/upload', {
      json: {
        filename: name,
        mimeType: mime,
        sizeBytes: buf.length,
        content: buf.toString('base64'),
      },
    });
  const accepted = (res, ...statuses) => statuses.includes(res.status);
  return { user, filesTotal, artifactsTotal, uploadJson, accepted };
}

async function groupFilesUpload(ctx) {
  const G = 'files/upload';
  const { filesTotal, uploadJson } = api(ctx);
  const clean = await uploadJson(
    'proof-clean.txt',
    'text/plain',
    Buffer.from('upload scan proof, clean control\n'),
  );
  const cleanOk = clean.status === 201 && Boolean(clean.data?.id);
  if (cleanOk) ctx.files.push(clean.data.id);
  check(`${G} clean control accepted`, cleanOk, `got ${describe(clean)}`);
  const virus = eicar();
  await judgeInfected(ctx, `${G} bare EICAR refused`, {
    buf: virus,
    controlOk: cleanOk,
    count: filesTotal,
    send: () => uploadJson('proof-eicar.txt', 'text/plain', virus),
  });
  await judgeRefused(ctx, `${G} wrong magic bytes (image/png holding text) refused`, {
    controlOk: cleanOk,
    count: filesTotal,
    statuses: [422],
    send: () =>
      uploadJson('proof-fake.png', 'image/png', Buffer.from('this is not a png file at all\n')),
  });
  const infectedZip = buildZip([{ name: 'notes.txt', data: virus }]);
  await judgeInfected(ctx, `${G} zip with an EICAR member refused (archive scan)`, {
    buf: infectedZip,
    controlOk: cleanOk,
    count: filesTotal,
    send: () => uploadJson('proof-archive.zip', 'application/zip', infectedZip),
  });
  const cleanZip = await uploadJson(
    'proof-clean.zip',
    'application/zip',
    buildZip([{ name: 'notes.txt', data: 'a clean member\n' }]),
  );
  if (cleanZip.data?.id) ctx.files.push(cleanZip.data.id);
  check(`${G} clean zip accepted`, cleanZip.status === 201, `got ${describe(cleanZip)}`);
}

/** init, chunks, complete: returns where it stopped and the last answer. */
async function chunkedUpload(ctx, name, mime, buf, parts = 2) {
  const { user } = api(ctx);
  const pieceLength = Math.ceil(buf.length / parts);
  const pieces = Array.from({ length: parts }, (_, index) =>
    buf.subarray(index * pieceLength, (index + 1) * pieceLength),
  );
  const init = await user('POST', '/files/upload/chunked/init', {
    json: { filename: name, mimeType: mime, sizeBytes: buf.length, totalChunks: pieces.length },
  });
  const uploadId = init.data?.uploadId;
  if (![200, 201].includes(init.status) || typeof uploadId !== 'string')
    return { stage: 'init', res: init };
  for (const [index, piece] of pieces.entries()) {
    const sent = await user('POST', `/files/upload/chunked/${uploadId}/chunks/${String(index)}`, {
      json: { content: piece.toString('base64') },
    });
    if (![200, 201].includes(sent.status)) return { stage: 'chunk', res: sent };
  }
  return {
    stage: 'complete',
    res: await user('POST', `/files/upload/chunked/${uploadId}/complete`, { json: {} }),
  };
}

async function groupFilesChunked(ctx) {
  const G = 'files/upload/chunked';
  const { filesTotal } = api(ctx);
  const clean = await chunkedUpload(
    ctx,
    'proof-chunked.txt',
    'text/plain',
    Buffer.from('chunked clean control, second half\n'),
  );
  const cleanOk =
    clean.stage === 'complete' && clean.res.status === 201 && Boolean(clean.res.data?.id);
  if (clean.res.data?.id) ctx.files.push(clean.res.data.id);
  check(
    `${G} clean control accepted`,
    cleanOk,
    `stopped at ${clean.stage}, got ${describe(clean.res)}`,
  );
  const virus = eicar();
  await judgeInfected(ctx, `${G} EICAR split across the chunk boundary refused at complete`, {
    buf: virus,
    controlOk: cleanOk,
    count: filesTotal,
    send: async () =>
      (await chunkedUpload(ctx, 'proof-chunked-eicar.txt', 'text/plain', virus)).res,
  });
  await judgeRefused(ctx, `${G} wrong magic bytes (image/png holding text) refused at complete`, {
    controlOk: cleanOk,
    count: filesTotal,
    statuses: [422],
    send: async () =>
      (
        await chunkedUpload(
          ctx,
          'proof-chunked-fake.png',
          'image/png',
          Buffer.from('not a png, split in two\n'),
        )
      ).res,
  });
}

async function groupExtractText(ctx) {
  const G = 'files/extract-text';
  const { user } = api(ctx);
  const read = (name, buf) =>
    user('POST', '/files/extract-text', {
      json: { filename: name, contentBase64: buf.toString('base64') },
    });
  const clean = await read('proof.rtf', buildRtf('upload scan proof text'));
  const cleanOk =
    clean.status < 300 && String(clean.data?.text ?? '').includes('upload scan proof');
  check(`${G} clean RTF read as text`, cleanOk, `got ${describe(clean)}`);
  const virus = eicar();
  const infectedDocx = buildDocx('hello', [{ name: 'notes.txt', data: virus }]);
  const cleanDocx = await read('proof.docx', buildDocx('clean docx control'));
  await judgeInfected(ctx, `${G} DOCX with an EICAR member refused, no text returned`, {
    buf: infectedDocx,
    controlOk: cleanOk && cleanDocx.status < 300,
    statuses: [400, 415, 422],
    send: async () => {
      const res = await read('proof-infected.docx', infectedDocx);
      return typeof res.data?.text === 'string' && res.data.text !== ''
        ? { ...res, status: 200 }
        : res;
    },
  });
  await judgeRefused(ctx, `${G} PDF-named text refused (wrong magic bytes)`, {
    controlOk: cleanOk,
    send: () => read('proof-fake.pdf', Buffer.from('this is not a pdf\n')),
  });
}

async function groupTranscribeText(ctx) {
  const G = 'files/transcribe-text';
  const { user } = api(ctx);
  // Billed route: nothing here may pass the media probe, so nothing reaches a paid provider.
  const read = (name, mime, buf) =>
    user('POST', '/files/transcribe-text', {
      json: { fileName: name, mimeType: mime, contentBase64: buf.toString('base64') },
    });
  const control = await read('proof.mp4', 'video/mp4', buildMp4Like());
  const controlOk = control.status === 422 && control.code === 'TRANSCRIBE_READ_MEDIA_UNREADABLE';
  check(
    `${G} MP4-shaped clean control reaches the media probe`,
    controlOk,
    `got ${describe(control)}`,
  );
  const embedded = buildMp4Like(Buffer.concat([Buffer.alloc(32), marker()]));
  const virus = eicar();
  if (ctx.markerReady) {
    await judgeInfected(
      ctx,
      `${G} MP4-shaped file with the marker signature refused before the probe`,
      {
        buf: embedded,
        controlOk,
        send: () => read('proof-infected.mp4', 'video/mp4', embedded),
      },
    );
  } else {
    await judgeInfected(
      ctx,
      `${G} EICAR refused before the probe (antivirus and magic bytes both fire)`,
      {
        buf: virus,
        controlOk,
        send: () => read('proof-infected.mp3', 'audio/mpeg', virus),
      },
    );
  }
  await judgeRefused(ctx, `${G} PNG bytes named .mp4 refused (wrong magic bytes)`, {
    controlOk,
    statuses: [422],
    send: () => read('proof-fake.mp4', 'video/mp4', buildPng()),
  });
}

async function groupArtifacts(ctx) {
  const G = 'artifacts';
  const { user, artifactsTotal } = api(ctx);
  const publish = (text) =>
    user('POST', '/artifacts', {
      json: {
        filename: 'proof.txt',
        mimeType: 'text/plain',
        content: text,
        sha256: sha256(Buffer.from(text, 'utf8')),
      },
    });
  const clean = await publish('upload scan proof, clean artifact\n');
  const cleanOk = clean.status === 201 && Boolean(clean.data?.id);
  if (cleanOk) ctx.artifacts.push(clean.data.id);
  check(`${G} clean text published`, cleanOk, `got ${describe(clean)}`);
  const virus = eicar();
  await judgeInfected(ctx, `${G} EICAR text refused`, {
    buf: virus,
    controlOk: cleanOk,
    count: artifactsTotal,
    send: () => publish(virus.toString('latin1')),
  });
}

async function groupFeedback(ctx) {
  const G = 'feedback';
  const { user, uploadJson } = api(ctx);
  const png = buildPng();
  const ticket = (fileId, size) =>
    user('POST', '/feedback', {
      json: {
        type: 'GENERAL_FEEDBACK',
        title: 'QA upload scan proof (automated, safe to close)',
        contentMarkdown: 'Automated upload scan proof ticket.',
        attachments: [
          {
            fileId,
            filename: 'proof.png',
            mimeType: 'image/png',
            sizeBytes: size,
            isScreenshot: true,
          },
        ],
      },
    });
  const uploaded = await uploadJson('proof.png', 'image/png', png);
  if (uploaded.data?.id) ctx.files.push(uploaded.data.id);
  const uploadOk = uploaded.status === 201 && Boolean(uploaded.data?.id);
  const referenced = uploadOk ? await ticket(uploaded.data.id, png.length) : uploaded;
  const cleanOk = uploadOk && referenced.status === 201;
  check(
    `${G} clean PNG uploaded then referenced by fileId`,
    cleanOk,
    `upload ${describe(uploaded)}, ticket ${describe(referenced)}`,
  );
  await judgeRefused(ctx, `${G} a made-up fileId is refused (must be a stored, scanned file)`, {
    controlOk: cleanOk,
    statuses: [400],
    send: () => ticket(`cm${randomBytes(11).toString('hex')}`, png.length),
  });
  const poisoned = buildPng(marker());
  await judgeInfected(
    ctx,
    `${G} PNG carrying the marker signature refused at upload (no fileId to attach)`,
    {
      buf: poisoned,
      needsMarker: true,
      controlOk: cleanOk,
      count: api(ctx).filesTotal,
      send: () => uploadJson('proof-infected.png', 'image/png', poisoned),
    },
  );
}

async function groupPluginImport(ctx) {
  const G = 'plugins/imports/preview/upload';
  const { user } = api(ctx);
  const preview = (name, buf) => {
    const form = new FormData();
    form.append('file', new Blob([buf]), name);
    return user('POST', '/plugins/imports/preview/upload', { body: form });
  };
  const clean = await preview('proof-plugin.zip', buildPluginZip());
  const cleanOk = clean.status === 200 && Boolean(clean.data?.draft?.draftId);
  check(`${G} clean plugin zip accepted`, cleanOk, `got ${describe(clean)}`);
  const infected = buildPluginZip([{ name: 'notes.txt', data: eicar() }]);
  await judgeInfected(ctx, `${G} plugin zip with an EICAR text member refused, no draft returned`, {
    buf: infected,
    controlOk: cleanOk,
    send: async () => {
      const res = await preview('proof-plugin-infected.zip', infected);
      return res.data?.draft === undefined ? res : { ...res, status: 200 };
    },
  });
  await judgeRefused(ctx, `${G} PNG bytes named .zip refused`, {
    controlOk: cleanOk,
    send: () => preview('proof-fake.zip', buildPng()),
  });
}

async function groupWorkspaceAction(ctx) {
  const G = 'workspace/actions (upload action)';
  const { user } = api(ctx);
  const connectors = await user('GET', '/workspace/connectors');
  const list = Array.isArray(connectors.data) ? connectors.data : (connectors.data?.data ?? []);
  skip(
    G,
    `an upload draft needs a connected OneDrive, SharePoint or Google Drive connector with WRITE permission (OAuth), which a headless run cannot create; the QA user has ${String(Array.isArray(list) ? list.length : 0)} connector(s) (connector list answered ${String(connectors.status)}). Not faked`,
  );
}

async function groupLiveAudio() {
  // Not faked and not sent: since the owner decision of 2026-11-26 (sources.service capabilityFor) no link resolves to
  // BROWSER_CAPTURE any more, so no session can ever pass the route's own capability check. A session made from a
  // YouTube link is RECORDED and would only start a video download as a side effect of this proof.
  skip(
    'live/sessions/:id/audio',
    'the route answers 422 LIVE_CAPTURE_NOT_SUPPORTED for every session (no source resolves to BROWSER_CAPTURE any more), before it reads the body: a WAV cannot reach the scan of this route from outside, so this proof cannot exercise it',
  );
}

async function groupHighlightUpload(ctx) {
  const G = 'highlights/uploads';
  const state = containerState(ctx.options.highlightClamavContainer);
  if (state === null || state.status !== 'running') {
    return skip(
      G,
      `the worker scan needs the highlight-scan profile (container ${ctx.options.highlightClamavContainer}); it is not running, and a dev stack without it refuses every upload as "scan unavailable". Start it with COMPOSE_PROFILES=highlight-scan`,
    );
  }
  const { user } = api(ctx);
  const upload = async (buf) => {
    const created = await user('POST', '/highlights/uploads', {
      json: { sizeBytes: buf.length, extension: 'mp4' },
    });
    const id = created.data?.id;
    if (created.status !== 201 || typeof id !== 'string') return { created };
    const chunk = await user('POST', `/highlights/uploads/${id}/chunks/0`, {
      body: buf,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    if (chunk.status !== 200) return { created, chunk };
    const completed = await user('POST', `/highlights/uploads/${id}/complete`, { json: {} });
    let view = completed;
    const deadline = Date.now() + HIGHLIGHT_CHECK_WAIT_MS;
    while (['UPLOADING', 'VALIDATING'].includes(view.data?.status) && Date.now() < deadline) {
      await sleep(2000);
      view = await user('GET', `/highlights/uploads/${id}`);
    }
    return { created, chunk, completed, view, id };
  };
  const finish = (result) => result.view?.data ?? {};
  const control = await upload(buildMp4Like(Buffer.alloc(2048)));
  const controlView = finish(control);
  const controlOk =
    controlView.status === 'READY' ||
    (controlView.status === 'REJECTED' &&
      !/INFECTED|SCAN_UNAVAILABLE/u.test(String(controlView.errorCode ?? '')));
  check(
    `${G} MP4-shaped clean control reaches the probe`,
    controlOk,
    `status ${String(controlView.status)} ${String(controlView.errorCode ?? '')}`.trim() ||
      `create ${describe(control.created)}`,
  );
  const poisoned = buildMp4Like(Buffer.concat([Buffer.alloc(1024), marker()]));
  if (!ctx.markerReady) {
    return skip(
      `${G} MP4-shaped file with the marker signature rejected as infected`,
      'EICAR cannot ride inside an MP4 (ClamAV matches it as a whole file only); rerun with --test-signature',
    );
  }
  if (!ctx.highlightMarkerReady) {
    return skip(
      `${G} MP4-shaped file with the marker signature rejected as infected`,
      'the marker signature could not be installed in the highlight scanner container',
    );
  }
  if (!controlOk) {
    return check(
      `${G} MP4-shaped file with the marker signature rejected as infected`,
      false,
      'the clean control was not accepted, so a refusal here would prove nothing',
    );
  }
  const infected = await upload(poisoned);
  const view = finish(infected);
  check(
    `${G} MP4-shaped file with the marker signature rejected as infected`,
    view.status === 'REJECTED' && view.errorCode === 'HIGHLIGHT_UPLOAD_INFECTED',
    `status ${String(view.status)} ${String(view.errorCode ?? '')}`.trim(),
  );
}

async function groupInternal(ctx) {
  const G = 'internal';
  const token = process.env.INTER_SERVICE_AUTH_TOKEN;
  if (!token)
    return skip(G, 'INTER_SERVICE_AUTH_TOKEN is not in the environment; run with --env-file=.env');
  const direct = assertLocalBase(ctx.options.fileServiceDirect).origin;
  const scan = (name, mime, buf) =>
    http(`${direct}/api/v1`, null, 'POST', '/internal/files/scan', {
      service: token,
      json: { filename: name, mimeType: mime, contentBase64: buf.toString('base64') },
    });
  const clean = await scan('proof.txt', 'text/plain', Buffer.from('internal scan clean control\n'));
  if (clean.status === 404) {
    return skip(
      `${G} POST /internal/files/scan`,
      'the route does not exist in the running file-service yet (404): the contract is not deployed here',
    );
  }
  const cleanOk = clean.status === 200 && clean.data?.clean === true;
  check(`${G} scan: clean control answers 200 clean:true`, cleanOk, `got ${describe(clean)}`);
  const virus = eicar();
  await judgeInfected(ctx, `${G} scan: EICAR answers 422`, {
    buf: virus,
    controlOk: cleanOk,
    send: () => scan('proof.txt', 'text/plain', virus),
  });
  await judgeRefused(ctx, `${G} scan: wrong magic bytes answer 422`, {
    controlOk: cleanOk,
    statuses: [422],
    send: () => scan('proof.png', 'image/png', Buffer.from('not a png\n')),
  });
  const { filesTotal } = api(ctx);
  await judgeInfected(ctx, `${G} upload-internal: EICAR refused, nothing stored`, {
    buf: virus,
    controlOk: cleanOk,
    count: filesTotal,
    send: () =>
      http(`${direct}/api/v1`, null, 'POST', '/internal/files/upload-internal', {
        service: token,
        json: {
          userId: ctx.qa.id,
          filename: 'proof.txt',
          mimeType: 'text/plain',
          contentBase64: virus.toString('base64'),
        },
      }),
  });
}

/** A restarting service answers 502 (or refuses the connection) for a few seconds; a hung request is not that. */
const isRestarting = (res) =>
  res.status === 502 || (res.status === 0 && res.message !== 'TimeoutError');

/**
 * Wait (bounded) until file-service answers, so a restart blip is not reported as a failure. With the scanner up it
 * needs a clean upload to work; `listOnly` (scanner stopped on purpose) only needs the file list to answer.
 */
async function waitForFileService(ctx, listOnly = false) {
  const deadline = Date.now() + STACK_READY_WAIT_MS;
  const { uploadJson, user } = api(ctx);
  while (Date.now() < deadline) {
    if (listOnly) {
      if ((await user('GET', '/files?limit=1')).status === 200) return true;
    } else {
      const probe = await uploadJson('proof-ready.txt', 'text/plain', Buffer.from('ready probe'));
      if (probe.status === 201) {
        if (probe.data?.id) await user('DELETE', `/files/${probe.data.id}`);
        return true;
      }
    }
    await sleep(3000);
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// Scanner control: marker signature, outage, restore
// ---------------------------------------------------------------------------------------------------------------

// The Highlight scanner listens on TCP only and reads its own config, so clamdscan must be given it (without it,
// "Could not connect to clamd on LocalSocket" and the infected case can never run there).
function clamdscan(container, args, input) {
  const config = container.includes('highlight')
    ? ['--config-file=/etc/claw-clamav/clamd.conf']
    : [];
  const stdin = input === undefined ? [] : ['-i'];
  return docker(['exec', ...stdin, container, 'clamdscan', ...config, ...args], input);
}

function installMarker(ctx, container) {
  const state = containerState(container);
  if (state === null || state.status !== 'running') return false;
  const copied = docker([
    'cp',
    ctx.markerFile,
    `${container}:${CLAMD_DATABASE_DIR}/${MARKER_DATABASE_FILE}`,
  ]);
  if (!copied.ok) return false;
  ctx.installedIn.add(container);
  return clamdscan(container, ['--reload']).ok;
}

async function markerDetected(container) {
  const run = clamdscan(container, ['--stream', '-'], marker());
  return /FOUND/u.test(run.out);
}

async function waitForMarker(container) {
  const deadline = Date.now() + SCANNER_RELOAD_WAIT_MS;
  while (Date.now() < deadline) {
    if (await markerDetected(container)) return true;
    await sleep(3000);
  }
  return false;
}

function removeMarker(ctx) {
  for (const container of ctx.installedIn) {
    docker(['exec', container, 'rm', '-f', `${CLAMD_DATABASE_DIR}/${MARKER_DATABASE_FILE}`]);
    clamdscan(container, ['--reload']);
  }
  ctx.installedIn.clear();
}

/** Idempotent: starts the scanner if the proof stopped it, and waits (bounded) until Docker calls it healthy. */
async function restoreScanner(ctx) {
  if (!ctx.scannerStopped) return true;
  const name = ctx.options.clamavContainer;
  docker(['start', name]);
  const deadline = Date.now() + SCANNER_HEALTHY_WAIT_MS;
  while (Date.now() < deadline) {
    const state = containerState(name);
    if (state?.status === 'running' && (state.health === 'healthy' || state.health === '')) {
      if (!ctx.clamd.reachable || (await clamdPing(ctx.clamd.endpoint))) {
        ctx.scannerStopped = false;
        return true;
      }
    }
    await sleep(5000);
  }
  return false;
}

async function groupOutage(ctx) {
  const G = 'outage';
  const name = ctx.options.clamavContainer;
  const before = containerState(name);
  if (before === null || before.status !== 'running') {
    return skip(
      G,
      `the scanner container ${name} is not running before the test, so there is nothing to stop and the other results above are not meaningful either`,
    );
  }
  const { user, filesTotal, artifactsTotal, uploadJson } = api(ctx);
  // Stopping the scanner proves nothing when the route is already failing for another reason: check first.
  const baseline = await uploadJson(
    'proof-baseline.txt',
    'text/plain',
    Buffer.from('outage baseline, scanner still up'),
  );
  if (baseline.data?.id) ctx.files.push(baseline.data.id);
  if (baseline.status !== 201) {
    return skip(
      G,
      `a clean upload is not accepted before the scanner is stopped (got ${describe(baseline)}), so an outage result would prove nothing; the scanner was NOT stopped`,
    );
  }
  const filesBefore = await filesTotal();
  const artifactsBefore = await artifactsTotal();
  console.log(`-- stopping ${name} (it is started again in a finally block)`);
  ctx.scannerStopped = true;
  const stopped = docker(['stop', '-t', '20', name]);
  if (!stopped.ok) {
    ctx.scannerStopped = false;
    return skip(
      G,
      `docker stop ${name} failed (${stopped.out.slice(0, 120)}); nothing was stopped`,
    );
  }
  try {
    if (ctx.clamd.reachable && (await clamdPing(ctx.clamd.endpoint))) {
      return check(
        `${G} scanner really stopped`,
        false,
        'clamd still answers after docker stop; the outage cannot be proven',
      );
    }
    // State that needs no scanner is prepared first, so every probe below starts together.
    const outageText = Buffer.from('outage clean upload\n');
    const outageChunk = Buffer.from('outage clean chunk\n');
    const chunkSession = await user('POST', '/files/upload/chunked/init', {
      json: {
        filename: 'proof-outage.txt',
        mimeType: 'text/plain',
        sizeBytes: outageChunk.length,
        totalChunks: 1,
      },
    });
    const chunkId = chunkSession.data?.uploadId;
    if (typeof chunkId === 'string') {
      await user('POST', `/files/upload/chunked/${chunkId}/chunks/0`, {
        json: { content: outageChunk.toString('base64') },
      });
    }
    const longTimeout = { timeoutMs: OUTAGE_REQUEST_TIMEOUT_MS };
    const probes = [
      [
        'files/upload',
        'files-upload',
        () =>
          user('POST', '/files/upload', {
            ...longTimeout,
            json: {
              filename: 'proof-outage.txt',
              mimeType: 'text/plain',
              sizeBytes: outageText.length,
              content: outageText.toString('base64'),
            },
          }),
      ],
      [
        'files/upload/chunked complete',
        'files-chunked',
        () =>
          typeof chunkId === 'string'
            ? user('POST', `/files/upload/chunked/${chunkId}/complete`, {
                ...longTimeout,
                json: {},
              })
            : Promise.resolve(chunkSession),
      ],
      [
        'files/extract-text',
        'files-extract-text',
        () =>
          user('POST', '/files/extract-text', {
            ...longTimeout,
            json: {
              filename: 'proof.rtf',
              contentBase64: buildRtf('outage clean text').toString('base64'),
            },
          }),
      ],
      [
        'files/transcribe-text',
        'files-transcribe-text',
        () =>
          user('POST', '/files/transcribe-text', {
            ...longTimeout,
            json: {
              fileName: 'proof.mp4',
              mimeType: 'video/mp4',
              contentBase64: buildMp4Like().toString('base64'),
            },
          }),
      ],
      [
        'artifacts',
        'artifacts',
        () =>
          user('POST', '/artifacts', {
            ...longTimeout,
            json: {
              filename: 'proof.txt',
              mimeType: 'text/plain',
              content: 'outage clean artifact\n',
              sha256: sha256(Buffer.from('outage clean artifact\n')),
            },
          }),
      ],
      [
        'plugins/imports/preview/upload',
        'plugin-import',
        () => {
          const form = new FormData();
          form.append('file', new Blob([buildPluginZip()]), 'proof-plugin.zip');
          return user('POST', '/plugins/imports/preview/upload', { ...longTimeout, body: form });
        },
      ],
    ].filter(([, group]) => selected(group));
    if (selected('internal') && ctx.options.internal && process.env.INTER_SERVICE_AUTH_TOKEN) {
      const direct = assertLocalBase(ctx.options.fileServiceDirect).origin;
      probes.push([
        'internal/files/scan',
        'internal',
        () =>
          http(`${direct}/api/v1`, null, 'POST', '/internal/files/scan', {
            service: process.env.INTER_SERVICE_AUTH_TOKEN,
            timeoutMs: OUTAGE_REQUEST_TIMEOUT_MS,
            json: {
              filename: 'proof.txt',
              mimeType: 'text/plain',
              contentBase64: Buffer.from('clean\n').toString('base64'),
            },
          }),
      ]);
    }
    console.log(
      `-- ${String(probes.length)} probes in parallel (the scanner client retries for up to 90 s before it fails closed)`,
    );
    // The dev stack reloads a service on every source edit. A probe that lands on a restarting service (502, or the
    // connection refused) says nothing about the scanner, so it is asked again, with the scanner still stopped.
    const answers = probes.map(() => null);
    for (let round = 0; round < OUTAGE_ROUNDS; round += 1) {
      const todo = probes
        .map((_, index) => index)
        .filter((index) => answers[index] === null || isRestarting(answers[index]));
      if (todo.length === 0) break;
      if (round > 0) {
        console.log(
          `-- round ${String(round + 1)}: ${String(todo.length)} probe(s) hit a restarting service; asking again once it answers`,
        );
        await waitForFileService(ctx, true);
      }
      const replies = await Promise.all(todo.map((index) => probes[index][2]()));
      for (const [position, index] of todo.entries()) answers[index] = replies[position];
    }
    for (const [index, [label]] of probes.entries()) {
      const res = answers[index];
      const fails = res.status === 503 && SCANNER_UNAVAILABLE.test(`${res.code} ${res.message}`);
      check(
        `${G} ${label} fails closed with 503 ANTIVIRUS_UNAVAILABLE`,
        fails,
        `got ${describe(res)}`,
      );
    }
    skip(
      `${G} highlights/uploads`,
      'the worker checks an upload asynchronously with a 20 minute window before it reports SCAN_UNAVAILABLE: not waited for here',
    );
    skip(
      `${G} live/sessions/:id/audio`,
      'unreachable (LIVE_CAPTURE_NOT_SUPPORTED for every session), see the live line above',
    );
    skip(
      `${G} workspace upload action`,
      'no connected cloud-drive connector (see the workspace line above)',
    );
  } finally {
    console.log(`-- starting ${name} again`);
    const restored = await restoreScanner(ctx);
    check(
      `${G} scanner restored and healthy`,
      restored,
      restored
        ? 'container healthy and answering PING'
        : `NOT healthy after ${String(SCANNER_HEALTHY_WAIT_MS / 1000)} s: run "docker start ${name}" by hand`,
    );
    if (restored) {
      let ok = false;
      const deadline = Date.now() + 90_000;
      while (!ok && Date.now() < deadline) {
        const res = await uploadJson(
          'proof-restored.txt',
          'text/plain',
          Buffer.from('restored clean upload\n'),
        );
        ok = res.status === 201;
        if (ok && res.data?.id) ctx.files.push(res.data.id);
        else await sleep(5000);
      }
      check(
        `${G} clean upload accepted again after the restore`,
        ok,
        ok ? 'got 201' : 'still refused 90 s after the scanner was healthy',
      );
    }
  }
  const filesAfter = await filesTotal();
  const artifactsAfter = await artifactsTotal();
  const restoredProbe = results.some(
    (result) =>
      result.id.endsWith('accepted again after the restore') && result.verdict === VERDICT.PASS,
  );
  check(
    `${G} nothing was stored while the scanner was down`,
    filesBefore !== null &&
      filesAfter === filesBefore + (restoredProbe ? 1 : 0) &&
      artifactsAfter === artifactsBefore,
    `files ${String(filesBefore)} -> ${String(filesAfter)}${restoredProbe ? ' (+1 is the restore probe)' : ''}, artifacts ${String(artifactsBefore)} -> ${String(artifactsAfter)}`,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------------------------

function printPlan() {
  console.log(`Plan (--dry-run: nothing is sent, nothing is stopped). Base ${options.base}`);
  console.log(
    `Options: outage=${String(options.outage)} test-signature=${String(options.testSignature)} internal=${String(options.internal)} strict=${String(options.strict)}`,
  );
  const virus = eicar();
  console.log(
    `EICAR: assembled from two halves, ${String(virus.length)} bytes (expected ${String(EICAR_BYTES)}), md5 ${md5(virus) === EICAR_MD5 ? 'matches the public test file' : 'DOES NOT MATCH'}`,
  );
  for (const group of GROUPS) {
    const off =
      (group.id === 'outage' && !options.outage) ||
      (group.id === 'internal' && !options.internal) ||
      !selected(group.id);
    console.log(`\n${off ? '[off] ' : ''}${group.id}: ${group.route}`);
    for (const line of group.cases) console.log(`   - ${line}`);
  }
}

async function main() {
  if (options.help) {
    console.log(
      `Usage: node --env-file=.env scripts/qa/upload-scan-proof.mjs [--dry-run] [--no-outage] [--test-signature] [--internal] [--only=ids] [--strict] [--base=URL]\nGroups: ${GROUPS.map((group) => group.id).join(', ')}`,
    );
    return 0;
  }
  if (options.unknown.length > 0) {
    console.error(`Unknown option(s): ${options.unknown.join(' ')}`);
    return 2;
  }
  // Safety first, even for a dry run: every endpoint this script can reach must be local.
  const base = assertLocalBase(options.base);
  const clamdEndpoint = parseLocalEndpoint(options.clamd);
  assertLocalBase(options.fileServiceDirect);
  if (options.dryRun) {
    printPlan();
    return 0;
  }
  // The dev CA is a development root: Node only reads NODE_EXTRA_CA_CERTS at start, so hand it over once.
  // (--env-file sets the variable too late for that, so it is not a reason to skip this.)
  const fromEnv = process.env.NODE_EXTRA_CA_CERTS ? resolve(process.env.NODE_EXTRA_CA_CERTS) : '';
  const caFile =
    fromEnv !== '' && existsSync(fromEnv) ? fromEnv : join(process.cwd(), 'certs', 'rootCA.pem');
  if (
    base.protocol === 'https:' &&
    !process.env.UPLOAD_SCAN_PROOF_RESPAWNED &&
    existsSync(caFile)
  ) {
    const again = spawnSync(process.execPath, [SCRIPT, ...process.argv.slice(2)], {
      stdio: 'inherit',
      env: { ...process.env, NODE_EXTRA_CA_CERTS: caFile, UPLOAD_SCAN_PROOF_RESPAWNED: '1' },
    });
    return again.status ?? 2;
  }
  try {
    process.loadEnvFile('.env');
  } catch {
    // The environment may already carry the values (node --env-file=.env).
  }
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    console.error(
      'Precondition: ADMIN_EMAIL and ADMIN_PASSWORD (the LOCAL dev admin) must be set, e.g. node --env-file=.env ...',
    );
    return 2;
  }
  const baseUrl = options.base.replace(/\/+$/u, '');
  const health = await http(baseUrl, null, 'GET', '/health', { timeoutMs: 15_000 });
  if (health.status !== 200) {
    console.error(
      `Precondition: the local stack does not answer ${baseUrl}/health (got ${String(health.status)}). Start it, or use --dry-run.`,
    );
    return 2;
  }

  const ctx = {
    options,
    base: baseUrl,
    clamd: { endpoint: clamdEndpoint, reachable: await clamdPing(clamdEndpoint) },
    qa: { id: '', token: '' },
    files: [],
    artifacts: [],
    installedIn: new Set(),
    markerReady: false,
    highlightMarkerReady: false,
    markerFile: '',
    scannerStopped: false,
  };
  const scratch = mkdtempSync(join(tmpdir(), 'upload-scan-proof-'));
  ctx.markerFile = join(scratch, MARKER_DATABASE_FILE);
  let admin = '';
  let finished = false;
  const cleanup = async () => {
    if (finished) return;
    finished = true;
    await restoreScanner(ctx);
    removeMarker(ctx);
    const { user } = api(ctx);
    for (const id of ctx.files) await user('DELETE', `/files/${id}`);
    for (const id of ctx.artifacts) await user('DELETE', `/artifacts/${id}`);
    if (ctx.qa.id && admin) {
      await http(baseUrl, admin, 'POST', `/users/${ctx.qa.id}/ban`, {
        json: { reason: 'QA account, upload scan proof finished' },
      });
    }
    rmSync(scratch, { recursive: true, force: true });
  };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      console.error(`\n${signal}: restoring the scanner before exiting`);
      cleanup().finally(() => process.exit(130));
    });
  }

  try {
    const loginAdmin = await http(baseUrl, null, 'POST', '/auth/login', {
      json: { email: adminEmail, password: adminPassword },
    });
    admin = loginAdmin.data?.tokens?.accessToken ?? '';
    if (!admin) {
      console.error(`Precondition: the local admin login failed (${describe(loginAdmin)}).`);
      return 2;
    }
    const password = `Qa-${randomBytes(12).toString('base64url')}9a!`;
    const suffix = randomBytes(4).toString('hex');
    const email = `qa-scan-${suffix}@claw.local`;
    const created = await http(baseUrl, admin, 'POST', '/users', {
      json: { email, username: `qa_scan_${suffix}`, password },
    });
    // An admin-made account must change its password before anything else answers it (ADR-265).
    const first = await http(baseUrl, null, 'POST', '/auth/login', { json: { email, password } });
    const nextPassword = `Qa-${randomBytes(12).toString('base64url')}9a!`;
    await http(baseUrl, first.data?.tokens?.accessToken ?? '', 'PATCH', '/users/me/password', {
      json: { currentPassword: password, newPassword: nextPassword },
    });
    const loginQa = await http(baseUrl, null, 'POST', '/auth/login', {
      json: { email, password: nextPassword },
    });
    ctx.qa = { id: created.data?.id ?? '', token: loginQa.data?.tokens?.accessToken ?? '' };
    if (!ctx.qa.token) {
      console.error(
        `Precondition: the QA user could not be created or signed in (${describe(created)} / ${describe(loginQa)}).`,
      );
      return 2;
    }
    console.log(
      `QA user created (id ${ctx.qa.id}); scanner endpoint ${ctx.clamd.reachable ? 'reachable' : 'NOT reachable'} from the host`,
    );
    if (!(await waitForFileService(ctx))) {
      console.error(
        `Precondition: file-service did not accept a clean upload from the QA user within ${String(STACK_READY_WAIT_MS / 1000)} s (it may be restarting). Nothing was tested.`,
      );
      return 2;
    }
    const scanner = containerState(options.clamavContainer);
    if (
      scanner === null ||
      scanner.status !== 'running' ||
      (ctx.clamd.reachable === false && options.outage)
    ) {
      console.error(
        `Precondition: the scanner container ${options.clamavContainer} is not running or its port is not reachable (${ctx.clamd.endpoint.host}:${String(ctx.clamd.endpoint.port)}).`,
      );
      return 2;
    }
    if (options.testSignature) {
      writeFileSync(ctx.markerFile, markerSignatureLine());
      const mainOk =
        installMarker(ctx, options.clamavContainer) &&
        (await waitForMarker(options.clamavContainer));
      ctx.markerReady = mainOk;
      const highlight = containerState(options.highlightClamavContainer);
      ctx.highlightMarkerReady =
        highlight?.status === 'running' &&
        installMarker(ctx, options.highlightClamavContainer) &&
        (await waitForMarker(options.highlightClamavContainer));
      console.log(
        `marker signature: ${mainOk ? 'installed and detected' : 'NOT installed'} in ${options.clamavContainer}; ${ctx.highlightMarkerReady ? 'installed' : 'not available'} in ${options.highlightClamavContainer} (removed at the end)`,
      );
    }
    const runners = {
      'files-upload': groupFilesUpload,
      'files-chunked': groupFilesChunked,
      'files-extract-text': groupExtractText,
      'files-transcribe-text': groupTranscribeText,
      artifacts: groupArtifacts,
      feedback: groupFeedback,
      'plugin-import': groupPluginImport,
      'workspace-action': groupWorkspaceAction,
      'live-audio': groupLiveAudio,
      'highlight-upload': groupHighlightUpload,
    };
    for (const [id, run] of Object.entries(runners)) {
      if (!selected(id)) continue;
      try {
        await run(ctx);
      } catch (error) {
        record(
          id,
          VERDICT.FAIL,
          `the group threw: ${error?.name ?? 'Error'} ${String(error?.message ?? '').slice(0, 120)}`,
        );
      }
    }
    if (options.internal && selected('internal')) {
      try {
        await groupInternal(ctx);
      } catch (error) {
        record('internal', VERDICT.FAIL, `the group threw: ${error?.name ?? 'Error'}`);
      }
    }
    if (options.outage && selected('outage')) {
      try {
        await groupOutage(ctx);
      } catch (error) {
        record(
          'outage',
          VERDICT.FAIL,
          `the group threw: ${error?.name ?? 'Error'} ${String(error?.message ?? '').slice(0, 120)}`,
        );
      }
    }
  } finally {
    await cleanup();
  }
  const summary = summarize(results, options.strict);
  console.log(`\n${summary.line}`);
  return summary.exitCode;
}

try {
  process.exitCode = await main();
} catch (error) {
  if (error instanceof UnsafeTargetError) {
    console.error(`REFUSED: ${error.message}`);
    process.exitCode = 2;
  } else {
    console.error(
      `Unexpected error: ${error?.name ?? 'Error'} ${String(error?.message ?? '').slice(0, 200)}`,
    );
    process.exitCode = 1;
  }
}
