import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Rule 73: every byte a user hands us is scanned (filename, magic bytes, archive bomb, ClamAV) before it is
// used. This guard finds every place the code can RECEIVE user bytes and fails unless that place is listed
// below WITH the file that scans it and a string that must still appear there. A new multipart interceptor,
// raw body parser, base64 / bytes / ndjson body field, import route or drive-upload action is a red test until
// its scan site is added in the same change (skills/add-an-upload-path.md).
//
// Found by reading what a service accepts, never by trusting a list: the discovery below walks every
// apps/*/src file, so a path nobody remembered still fails. context/upload-entry-points.md is the table.
//
// History: the 2026-12-03 audit found the file-service upload path was the only one that scanned: extract-text,
// transcribe-text, transcribe-chunk, transcribe-media, artifacts, plugin imports, live audio, drive uploads and
// the Highlight link source took bytes with no verdict. The owner order: 100 percent, very strict.
const root = path.resolve(import.meta.dirname, '..', '..');
const appsDir = path.join(root, 'apps');
const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  'generated',
  '__tests__',
  'coverage',
  '.next',
]);
// A git submodule owned by another window; it is not this repository's code.
const SKIPPED_APPS = new Set(['claw-coding-agent']);

const COMMENTS_AND_STRINGS =
  /\/\*[\s\S]*?\*\/|\/\/.*$|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/gm;
const stripComments = (source) =>
  source.replace(COMMENTS_AND_STRINGS, (token) => (token.startsWith('/') ? '' : token));
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));

// ---------------------------------------------------------------------------------------------------------
// What counts as a place user bytes arrive.
// ---------------------------------------------------------------------------------------------------------
const MULTIPART =
  /FileInterceptor|FilesInterceptor|AnyFilesInterceptor|FileFieldsInterceptor|@UploadedFiles?\b/;
const RAW_BODY = /express\.raw|bodyParser\.raw|\braw\(\s*\{|RawBodyRequest|rawBody\s*:\s*true/;
// A DTO or schema field that carries bytes: a base64 / data URL / NDJSON string, a byte buffer. A plain `content`
// string is chat or memory text everywhere, so it only counts in a file whose name says it is a file, an upload,
// an import or an artifact.
const BYTES_FIELD =
  /\b(?:\w*[bB]ase64\w*|dataUrl|\w*DataUrl|ndjson)\s*[?!]?\s*:|\b(?:bytes|content)\s*[?!]?\s*:\s*(?:z\s*\.\s*(?:string|instanceof)|string\b|Buffer\b|Uint8Array\b)/;
const FILE_LIKE_NAME =
  /(upload|import|artifact|attachment|file|media|audio|video|image|portable|chunk)/i;
const INLINE_BODY = /@Body\([^)]*\)\s*\w+\s*:\s*\{[^}]*\b(?:ndjson|\w*[bB]ase64\w*|dataUrl)\b/;
const IMPORT_ROUTE = /@Post\(\s*['"`](?:[^'"`]*\/)?import['"`]\s*\)/;
const BYTE_ROUTE =
  /@Post\(\s*['"`](?:[^'"`]*\/)?(?:upload|upload-internal|scan|scan-stream|store-[\w-]+)['"`]\s*\)/;
const DRIVE_UPLOAD_ACTION = /\bUPLOAD_(?:DRIVE|ONEDRIVE|SHAREPOINT)\b/;

function tsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : tsFiles(full);
    const keep =
      entry.isFile() &&
      entry.name.endsWith('.ts') &&
      !/\.(spec|test|d)\.ts$/.test(entry.name) &&
      !entry.name.endsWith('.fixtures.ts');
    return keep ? [full] : [];
  });
}

function sourceFiles() {
  return fs
    .readdirSync(appsDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !SKIPPED_APPS.has(entry.name) &&
        fs.existsSync(path.join(appsDir, entry.name, 'src')),
    )
    .flatMap((entry) => tsFiles(path.join(appsDir, entry.name, 'src')))
    .map((file) => {
      const name = path.relative(root, file).split(path.sep).join('/');
      return { name, source: stripComments(fs.readFileSync(file, 'utf8')) };
    });
}

function discover(files) {
  const hits = new Map();
  const add = (name, why) => hits.set(name, [...(hits.get(name) ?? []), why]);
  for (const { name, source } of files) {
    const base = path.posix.basename(name);
    const isFrontend = name.startsWith('apps/claw-frontend/');
    if (MULTIPART.test(source)) add(name, 'multipart interceptor');
    if (RAW_BODY.test(source)) add(name, 'raw body');
    const isShape = /\.(dto|schemas?)\.ts$/.test(base) || /\/(dto|dtos|schemas)\//.test(name);
    if (isShape && !isFrontend && BYTES_FIELD.test(source)) {
      const field = source.match(BYTES_FIELD)[0];
      const plainText = /^(?:content)\b/.test(field.trim()) && !FILE_LIKE_NAME.test(base);
      const byteCount = /^bytes\b/.test(field.trim()) && !FILE_LIKE_NAME.test(base);
      if (!plainText && !byteCount) add(name, 'bytes field');
    }
    if (base.endsWith('.controller.ts')) {
      if (INLINE_BODY.test(source)) add(name, 'inline bytes body');
      if (IMPORT_ROUTE.test(source)) add(name, 'import route');
      if (BYTE_ROUTE.test(source)) add(name, 'upload, scan or store route');
    }
    if (base.endsWith('.adapter.ts') && DRIVE_UPLOAD_ACTION.test(source)) {
      add(name, 'drive upload action');
    }
  }
  return hits;
}

// ---------------------------------------------------------------------------------------------------------
// The allow-list. Keyed by repo-relative path. Three shapes:
//   { scanSite, needle, anchor?, window?, reason }   the bytes are scanned in scanSite (needle must appear there;
//                                           with an anchor, within `window` characters (default WINDOW) after
//                                           the anchor, so a scan call elsewhere in a big file cannot satisfy it).
//   { scans: [{ scanSite, needle, anchor?, window?, before? }, ...], reason }   the same, for a file that receives bytes at
//                                           more than one route, each with its own scan site. `before` (needs an anchor):
//                                           the needle must appear BEFORE that string inside the window, so the scan
//                                           comes ahead of the enqueue, the write or the probe it protects.
//   { textOnly: true, cap: { file, needle }, reason }   a bounded text body that is parsed, never stored, decoded
//                                           to bytes or relayed as a file; the cap constant must still exist.
// Optional `nginx: [{ location, cap }]`: the edge cap for that route, equal in locations.conf AND the template.
// ---------------------------------------------------------------------------------------------------------
const WINDOW = 4_000;
const SIBLING_STORE = {
  scanSite: 'apps/claw-file-service/src/modules/files/services/files.service.ts',
  needle: 'runSecurityChecks',
  anchor: 'private storeSiblingBytes(',
  window: 900,
};
const scansOf = (entry) =>
  entry.scans ?? [
    { scanSite: entry.scanSite, needle: entry.needle, anchor: entry.anchor, window: entry.window },
  ];
const FILES = 'apps/claw-file-service/src/modules/files';
const FILES_SERVICE = `${FILES}/services/files.service.ts`;
const TRANSFORM = 'apps/claw-file-service/src/modules/file-transform';

const ALLOW_LIST = new Map([
  // ----- file-service: the reference pipeline (FileSecurityManager.runAllChecks via runSecurityChecks) -----
  [
    `${FILES}/dto/upload-file.dto.ts`,
    {
      scanSite: FILES_SERVICE,
      needle: 'runSecurityChecks',
      anchor: 'async uploadFile(',
      reason:
        'POST /files/upload: single-shot base64, scanned before the row exists (fail closed 503)',
    },
  ],
  [
    `${FILES}/dto/chunked-upload.dto.ts`,
    {
      scanSite: FILES_SERVICE,
      needle: 'runSecurityChecks',
      anchor: 'async completeChunkedUpload(',
      reason:
        'POST /files/upload/chunked/*: the assembled file is scanned at complete, never per chunk',
    },
  ],
  [
    `${TRANSFORM}/dto/file-transform.dto.ts`,
    {
      scans: [
        {
          // Text pasted in chat becomes an input file only after its scan.
          scanSite: `${TRANSFORM}/managers/transform-source.manager.ts`,
          anchor: 'private async textSource(',
          window: 900,
          needle: 'fileSecurityManager.assertClean(',
          before: 'writeStagedFile(',
        },
        {
          // A stored file is scanned again before the conversion worker opens it.
          scanSite: `${TRANSFORM}/managers/transform-source.manager.ts`,
          anchor: 'private async scannedRow(',
          window: 700,
          needle: 'fileSecurityManager.assertClean(',
          before: 'path: storagePath',
        },
        {
          // What the worker answers is scanned before it is stored.
          scanSite: FILES_SERVICE,
          anchor: 'async storeDerivedFile(',
          window: 900,
          needle: 'this.runSecurityChecks(',
          before: 'writeStoredFile(',
        },
      ],
      reason:
        'POST /internal/files/transform: every input is scanned before the isolated conversion worker gets it, and every file it answers is scanned before it is stored',
    },
  ],
  [
    `${FILES}/dto/extract-text.dto.ts`,
    {
      scanSite: FILES_SERVICE,
      needle: 'runSecurityChecks',
      anchor: 'async extractText(',
      reason:
        'POST /files/extract-text: bytes are parsed (pdf, docx, archives) so they are scanned first',
    },
  ],
  [
    `${FILES}/dto/transcribe-text.dto.ts`,
    {
      scanSite: `${FILES}/managers/transcription-read.manager.ts`,
      needle: 'security.assertClean',
      anchor: 'async read(',
      window: 1_500,
      reason:
        'POST /files/transcribe-text: bytes go to ffmpeg and a speech provider, so they are scanned first',
    },
  ],
  [
    `${FILES}/dto/transcribe-chunk.dto.ts`,
    {
      scanSite: `${FILES}/managers/transcription-chunk.manager.ts`,
      needle: 'security.assertClean',
      anchor: 'async transcribe(',
      window: 1_800,
      reason:
        'internal transcribe-chunk (Live audio): relayed to a speech provider, so scanned first',
    },
  ],
  [
    `${FILES}/dto/transcribe-media.dto.ts`,
    {
      scans: [
        {
          scanSite: `${FILES}/managers/transcription-media.manager.ts`,
          needle: 'scanRefusal(',
          anchor: 'private async prepare(',
          window: 1_000,
        },
        {
          scanSite: `${FILES}/managers/transcription-media.manager.ts`,
          needle: 'security.assertClean',
          anchor: 'private async scanRefusal(',
          window: 600,
        },
      ],
      reason:
        'internal transcribe-media (research, Highlight): ffmpeg and a speech provider, scanned first',
    },
  ],
  [
    `${FILES}/dto/store-generated-audio.dto.ts`,
    {
      ...SIBLING_STORE,
      reason:
        'internal store-generated-audio: model output goes through storeSiblingBytes, which scans before it stores',
    },
  ],
  [
    `${FILES}/dto/store-generated-video.dto.ts`,
    {
      ...SIBLING_STORE,
      reason:
        'internal store-generated-video: model output goes through storeSiblingBytes, which scans before it stores',
    },
  ],
  [
    `${FILES}/dto/store-image.dto.ts`,
    {
      ...SIBLING_STORE,
      reason:
        'internal store-image (image-service, file-generation): goes through storeSiblingBytes, which scans before it stores',
    },
  ],
  [
    `${FILES}/dto/web-picture.dto.ts`,
    {
      ...SIBLING_STORE,
      reason:
        'internal store-web-picture (chat-service, ADR-359): our own small copy, scanned again by storeSiblingBytes before it is stored',
    },
  ],
  [
    `${FILES}/controllers/files-web-picture-internal.controller.ts`,
    {
      ...SIBLING_STORE,
      reason: 'store-web-picture route: same store path; read-web-picture stores nothing',
    },
  ],
  [
    'apps/claw-chat-service/src/modules/chat-messages/dto/answer-pictures.dto.ts',
    {
      scanSite: `${FILES}/services/web-picture.service.ts`,
      anchor: 'async read(',
      window: 1_600,
      needle: 'this.files.scanBeforeUse(',
      reason:
        'picture cards (ADR-359): the reply of file-service read-web-picture, whose bytes were scanned and re-encoded there before chat-service sees them',
    },
  ],
  [
    `${FILES}/dto/scan-file.dto.ts`,
    {
      scanSite: FILES_SERVICE,
      needle: 'runSecurityChecks',
      anchor: 'async scanBytes(',
      window: 600,
      reason:
        'POST /internal/files/scan: the one scan other services call; the whole pipeline, nothing kept',
    },
  ],
  [
    'apps/claw-file-service/src/modules/file-transform/dto/file-transform.dto.ts',
    {
      scans: [
        {
          scanSite:
            'apps/claw-file-service/src/modules/file-transform/managers/transform-source.manager.ts',
          anchor: 'private async scannedRow(',
          window: 700,
          needle: 'fileSecurityManager.assertClean(',
          before: 'detectMimeTypeFromBytes(',
        },
        {
          scanSite:
            'apps/claw-file-service/src/modules/file-transform/managers/transform-source.manager.ts',
          anchor: 'private async textSource(',
          window: 900,
          needle: 'fileSecurityManager.assertClean(',
          before: 'writeStagedFile(',
        },
        {
          scanSite: FILES_SERVICE,
          anchor: 'async storeDerivedFile(',
          window: 900,
          needle: 'this.runSecurityChecks(',
          before: 'writeStoredFile(',
        },
      ],
      reason:
        'POST /internal/files/transform: stored files and pasted text are scanned before the isolated worker sees a byte; each file it answers is scanned and reopened before it is stored',
    },
  ],
  [
    `${FILES}/controllers/files.controller.ts`,
    {
      scanSite: FILES_SERVICE,
      needle: 'runSecurityChecks',
      anchor: 'private async prepareUpload(',
      window: 1_500,
      reason:
        'POST /files/upload and the chunked upload: scanned in prepareUpload before the row and the file exist',
    },
  ],
  [
    `${FILES}/controllers/files-internal.controller.ts`,
    {
      scans: [
        {
          scanSite: FILES_SERVICE,
          needle: 'runSecurityChecks',
          anchor: 'async createInternalFile(',
          window: 1_500,
        },
        {
          scanSite: FILES_SERVICE,
          needle: 'runSecurityChecks',
          anchor: 'async scanBytes(',
          window: 600,
        },
      ],
      reason:
        'internal upload-internal (Gmail attachments) and the scan route other services call: both run the whole pipeline; store-image and the generated-media routes are the DTO entries above',
    },
  ],
  [
    `${FILES}/controllers/files-scan-stream.controller.ts`,
    {
      scanSite: `${FILES}/services/scan-stream.service.ts`,
      needle: 'runMediaStreamChecks',
      anchor: 'async scan(',
      window: 2_000,
      reason:
        'POST /internal/files/scan-stream: a recording over 15 MB piped to clamd as it arrives (container check on the first bytes, then ClamAV; never held whole, stored or retried; service token, internal)',
    },
  ],
  [
    `${FILES}/controllers/files-generated-video-stream.controller.ts`,
    {
      scans: [
        {
          scanSite: `${FILES}/services/generated-video-stream.service.ts`,
          anchor: 'async store(',
          window: 2_500,
          needle: 'this.scanStaged(',
          before: 'storeArchiveOutput(',
        },
        {
          scanSite: `${FILES}/services/generated-video-stream.service.ts`,
          anchor: 'private async scanStaged(',
          window: 600,
          needle: 'runMediaStreamChecks',
        },
      ],
      reason:
        'POST /internal/files/store-generated-video-stream: a clip image-service made, sent as raw bytes; written to a private temp file, read back through the media stream checks (container check, then ClamAV) and only then copied into storage (service token, internal: nginx never routes it)',
    },
  ],
  [
    'apps/claw-file-service/src/modules/artifacts/dto/publish-artifact.dto.ts',
    {
      scanSite: 'apps/claw-file-service/src/modules/artifacts/services/artifacts.service.ts',
      needle: 'security.assertClean',
      anchor: 'async publish(',
      window: 2_500,
      reason:
        'POST /artifacts: the published page is a public file anyone can open, so it is scanned first',
      nginx: [{ location: '/api/v1/artifacts', cap: '8m' }],
    },
  ],
  // ----- Highlight: its own isolated worker and clamd (ADR-259) -----
  [
    'apps/claw-live-service/src/app/live-api.bootstrap.ts',
    {
      scans: [
        {
          scanSite:
            'apps/claw-live-service/src/modules/highlights/upload-check/services/highlight-upload-check.service.ts',
          needle: 'scanFile(',
        },
        {
          scanSite: 'apps/claw-live-service/src/modules/sessions/services/live-capture.service.ts',
          needle: 'guard.assertWav(',
        },
        {
          // The scan comes before the chunk is queued for the run.
          scanSite: 'apps/claw-live-service/src/modules/sessions/services/live-capture.service.ts',
          anchor: 'async ingest(',
          window: 3_500,
          needle: 'this.assertClean(',
          before: 'this.capture.enqueue(',
        },
      ],
      reason:
        'two raw mounts: Highlight upload chunks (4 MiB, assembled then sniffed, scanned by HighlightClamdClient and probed in the isolated worker) and Live audio chunks (scanned through file-service before they reach a speech provider)',
      nginx: [{ location: '~ ^/api/v1/highlights/uploads/[^/]+/chunks/[0-9]+$', cap: '4m' }],
    },
  ],
  // ----- plugin imports and drive uploads: scanned through file-service's scan endpoint -----
  [
    'apps/claw-plugin-service/src/modules/plugin-import/controllers/plugin-import.controller.ts',
    {
      scans: [
        {
          scanSite:
            'apps/claw-plugin-service/src/modules/plugin-import/services/plugin-import.service.ts',
          needle: 'scan.assertArchiveClean(',
        },
        {
          scanSite:
            'apps/claw-plugin-service/src/modules/plugin-import/services/plugin-import.service.ts',
          needle: 'scan.assertFilesClean(',
        },
      ],
      reason:
        'POST /plugins/imports/preview/upload and /preview/github: the archive, or every file fetched from the repository, is scanned through file-service before any entry is unpacked or parsed',
    },
  ],
  [
    'apps/claw-workspace-service/src/modules/workspace/adapters/google-drive.adapter.ts',
    {
      scanSite:
        'apps/claw-workspace-service/src/modules/workspace/adapters/google-drive.adapter.ts',
      needle: 'scanOutboundBytes(',
      reason: 'UPLOAD_DRIVE relays bytes to a third party, so they are scanned first',
    },
  ],
  [
    'apps/claw-workspace-service/src/modules/workspace/adapters/onedrive.adapter.ts',
    {
      scanSite: 'apps/claw-workspace-service/src/modules/workspace/adapters/onedrive.adapter.ts',
      needle: 'scanOutboundBytes(',
      reason: 'UPLOAD_ONEDRIVE relays bytes to a third party, so they are scanned first',
    },
  ],
  [
    'apps/claw-workspace-service/src/modules/workspace/adapters/sharepoint.adapter.ts',
    {
      scanSite: 'apps/claw-workspace-service/src/modules/workspace/adapters/sharepoint.adapter.ts',
      needle: 'scanOutboundBytes(',
      reason: 'UPLOAD_SHAREPOINT relays bytes to a third party, so they are scanned first',
    },
  ],
  // ----- bytes that arrive already cleared by file-service, or never become files -----
  [
    'apps/claw-image-service/src/modules/content-safety/dto/content-check.dto.ts',
    {
      scanSite: FILES_SERVICE,
      needle: 'runSecurityChecks',
      reason:
        'internal/content-check (service token): the same attachment pictures as internal/images/generate, read back from file-service by id (scanned when stored); only the content judge reads them, nothing is stored',
    },
  ],
  [
    'apps/claw-image-service/src/modules/image-generation/dto/generate-image.dto.ts',
    {
      scanSite: FILES_SERVICE,
      needle: 'runSecurityChecks',
      reason:
        'internal/images/generate (service token): the reference pictures (the first and up to 5 additional ones) and mask bytes are attachments chat-service read back from file-service by id, scanned when it was stored',
    },
  ],
  [
    'apps/claw-chat-service/src/modules/chat-messages/dto/internal-generate.dto.ts',
    {
      scanSite: FILES_SERVICE,
      needle: 'runSecurityChecks',
      reason:
        'internal generate (service token): images are attachments read back from file-service by id, scanned when they were stored',
    },
  ],
  [
    'apps/claw-live-service/src/modules/highlights/gateway/schemas/highlight-gateway-request.schema.ts',
    {
      scanSite:
        'apps/claw-live-service/src/modules/highlights/upload-check/services/highlight-upload-check.service.ts',
      needle: 'scanFile(',
      reason:
        'worker gateway (its own token): frames and audio are cut by the isolated worker from a source that was scanned there first',
    },
  ],
  [
    'apps/claw-memory-service/src/modules/memory-portable/controllers/memory-portable.controller.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-memory-service/src/modules/memory-portable/constants/memory-portable.constants.ts',
        needle: 'MEMORY_IMPORT_MAX_LINES',
      },
      reason:
        'POST /memories-portable/import: NDJSON text, at most MEMORY_IMPORT_MAX_LINES lines, parsed line by line; never stored as a file',
    },
  ],
  [
    'apps/claw-memory-service/src/modules/memory-portable/dto/import-memories.dto.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-memory-service/src/modules/memory-portable/constants/memory-portable.constants.ts',
        needle: 'MEMORY_IMPORT_NDJSON_MAX_CHARS',
      },
      reason:
        'the ndjson field: a string capped under the 4 MiB JSON body limit, parsed as text rows',
    },
  ],
  [
    'apps/claw-memory-service/src/modules/context-pack-portable/controllers/context-pack-portable.controller.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-memory-service/src/modules/context-pack-portable/constants/context-pack-portable.constants.ts',
        needle: 'CONTEXT_PACK_IMPORT_MAX_ITEMS',
      },
      reason:
        'POST /context-packs/import: a JSON pack of at most CONTEXT_PACK_IMPORT_MAX_ITEMS text items, each capped; never stored as a file',
    },
  ],
  [
    'apps/claw-file-generation-service/src/modules/file-generation/dto/generate-file.dto.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-file-generation-service/src/modules/file-generation/constants/file-asset.constants.ts',
        needle: 'GENERATE_MAX_CONTENT_CHARS',
      },
      reason:
        'model-written text rendered into a document by this service; the user hands over no bytes',
    },
  ],
  // ----- signed webhooks and raw bodies that are text, HMAC-checked, and capped -----
  [
    'apps/claw-agent-service/src/main.ts',
    {
      textOnly: true,
      cap: { file: 'apps/claw-agent-service/src/main.ts', needle: 'rawBody: true' },
      reason:
        'routine and channel webhooks: JSON text under the framework body limit, signature checked on the raw body',
    },
  ],
  [
    'apps/claw-agent-service/src/modules/agent/controllers/routine-webhook.controller.ts',
    {
      textOnly: true,
      cap: { file: 'apps/claw-agent-service/src/main.ts', needle: 'rawBody: true' },
      reason: 'routine webhook: HMAC over the raw JSON body, framework body limit',
    },
  ],
  [
    'apps/claw-agent-service/src/modules/channels/controllers/channel-webhook.controller.ts',
    {
      textOnly: true,
      cap: { file: 'apps/claw-agent-service/src/main.ts', needle: 'rawBody: true' },
      reason: 'channel webhook: signature over the raw JSON body, framework body limit',
    },
  ],
  [
    'apps/claw-payment-service/src/main.ts',
    {
      textOnly: true,
      cap: { file: 'apps/claw-payment-service/src/main.ts', needle: 'rawBody: true' },
      reason:
        'payment gateway webhooks: JSON text under the framework body limit, signature checked on the raw body',
    },
  ],
  [
    'apps/claw-payment-service/src/modules/webhooks/controllers/paymob-webhook.controller.ts',
    {
      textOnly: true,
      cap: { file: 'apps/claw-payment-service/src/main.ts', needle: 'rawBody: true' },
      reason: 'Paymob webhook: HMAC over the raw JSON body, framework body limit',
    },
  ],
  [
    'apps/claw-payment-service/src/modules/webhooks/controllers/paypal-webhook.controller.ts',
    {
      textOnly: true,
      cap: { file: 'apps/claw-payment-service/src/main.ts', needle: 'rawBody: true' },
      reason: 'PayPal webhook: signature verified on the raw JSON body, framework body limit',
    },
  ],
  [
    'apps/claw-workspace-service/src/main.ts',
    {
      textOnly: true,
      cap: { file: 'apps/claw-workspace-service/src/main.ts', needle: 'WEBHOOK_BODY_MAX_BYTES' },
      reason:
        'provider webhooks: the raw mount is capped by WEBHOOK_BODY_MAX_BYTES and checked by HMAC',
    },
  ],
  [
    'apps/claw-research-service/src/modules/catalog/controllers/catalog-admin.controller.ts',
    {
      scanSite: 'apps/claw-research-service/src/modules/catalog/services/catalog-import.service.ts',
      needle: 'this.scanner.scan(',
      anchor: 'private async assertClean(',
      reason:
        'POST research/catalog/sources/import (admin): the probe results JSON is serialized and cleared by file-service scan (ADR-262) before any row is read or written; 422 when not clean, 503 when the scanner gives no verdict, 413 over 15,000,000 bytes',
    },
  ],
]);

// Places user bytes (or bytes from a user's link) arrive that no pattern above can see, because the bytes are fetched or
// carried in a draft rather than declared in a DTO, a controller or a parser mount. They are checked for their scan call like
// every other entry, but they are not part of the discovery (so they are never "stale" for want of a hit).
const UNDISCOVERED = new Map([
  [
    `${FILES}/services/web-picture.service.ts`,
    {
      scans: [
        {
          // The scan comes before the size is read or the convert worker opens the picture.
          scanSite: `${FILES}/services/web-picture.service.ts`,
          anchor: 'async read(',
          window: 1_600,
          needle: 'this.files.scanBeforeUse(',
          before: 'this.copy(',
        },
      ],
      reason:
        'picture of a cited web page (ADR-359): fetched through the pinned egress with a size cap, typed from its bytes (no SVG, no HTML), scanned, then re-encoded in the isolated worker; only that copy is stored, after a second scan',
    },
  ],
  [
    'apps/claw-file-service/src/common/utilities/link-download.utility.ts',
    {
      scans: [
        {
          // The scan comes before anything parses, converts or stores the fetched bytes.
          scanSite: `${FILES}/services/link-file.service.ts`,
          anchor: 'async deliver(',
          window: 900,
          needle: 'this.files.scanBeforeUse(',
          before: 'this.produce(',
        },
        {
          scanSite: FILES_SERVICE,
          anchor: 'async scanBeforeUse(',
          window: 400,
          needle: 'this.runSecurityChecks(',
        },
      ],
      reason:
        'a link a user wrote in chat (ADR-315): fetched through the pinned egress with a size cap, then the whole pipeline runs before the bytes are parsed, converted or stored; upload-internal scans the stored output again',
    },
  ],
  [
    'apps/claw-live-service/src/modules/highlights/media/services/highlight-acquire-stage.service.ts',
    {
      scanSite:
        'apps/claw-live-service/src/modules/highlights/media/services/highlight-acquire-stage.service.ts',
      needle: 'scanner.scanDownloaded(',
      reason:
        'Highlight link source: the file yt-dlp downloaded is sniffed and scanned in the isolated worker before ffprobe or ffmpeg read a byte; no verdict retries, never goes on unscanned',
    },
  ],
  [
    'apps/claw-live-service/src/modules/highlights/media/managers/highlight-fetch-download.manager.ts',
    {
      scanSite:
        'apps/claw-live-service/src/modules/highlights/media/services/highlight-acquire-stage.service.ts',
      needle: 'scanner.scanDownloaded(',
      reason:
        'Highlight vendor link (ADR-302): the file the paid fetch service named is downloaded by the worker through the egress guard and scanned by the same acquire stage (sniff, ClamAV) before ffprobe or ffmpeg read a byte; no verdict retries, never goes on unscanned',
    },
  ],
  [
    'apps/claw-live-service/src/modules/media-links/managers/media-link-assemble.manager.ts',
    {
      scans: [
        {
          // Every downloaded file is scanned before ffmpeg (or any parser) opens it.
          scanSite:
            'apps/claw-live-service/src/modules/media-links/managers/media-link-assemble.manager.ts',
          anchor: 'async assemble(',
          window: 1_500,
          needle: 'this.scan(file',
          before: 'runBoundedProcess(',
        },
        {
          scanSite:
            'apps/claw-live-service/src/modules/media-links/managers/media-link-assemble.manager.ts',
          needle: 'guard.assertMediaFile(',
        },
        {
          // Nothing is stored before the assembled, scanned file.
          scanSite:
            'apps/claw-live-service/src/modules/media-links/services/media-link-fetch.service.ts',
          anchor: 'private async run(',
          window: 3_000,
          needle: 'this.assembler.assemble(',
          before: 'this.files.store(',
        },
      ],
      reason:
        'Chat link video: each file yt-dlp downloaded is sniffed and scanned through file-service before ffmpeg joins it or it is stored; upload-internal scans it again (ADR-271)',
    },
  ],
  [
    'apps/claw-live-service/src/modules/media-links/managers/media-link-probe.manager.ts',
    {
      scans: [
        {
          // A caption file is scanned before it is parsed.
          scanSite:
            'apps/claw-live-service/src/modules/media-links/managers/media-link-probe.manager.ts',
          anchor: 'private async read(',
          window: 900,
          needle: 'this.guard.assertCaptionBytes(',
          before: 'parseMediaLinkCaptions(',
        },
      ],
      reason:
        'Chat link captions: the file yt-dlp wrote from the platform is scanned through file-service before it is parsed or returned; no verdict means no captions (ADR-271)',
    },
  ],
  [
    'apps/claw-live-service/src/modules/media-links/managers/media-link-image.manager.ts',
    {
      scans: [
        {
          // The picture of a linked post is scanned before it is written anywhere.
          scanSite:
            'apps/claw-live-service/src/modules/media-links/managers/media-link-image.manager.ts',
          anchor: 'async fetch(',
          window: 700,
          needle: 'this.guard.assertImageBytes(',
          before: 'writeFile(',
        },
        {
          // The guard sniffs the content before it asks for a verdict.
          scanSite:
            'apps/claw-live-service/src/modules/file-scan/services/live-media-guard.service.ts',
          anchor: 'async assertImageBytes(',
          window: 500,
          needle: 'liveImageSniff(',
          before: 'this.check(',
        },
      ],
      reason:
        'Chat link image post: the one picture fetched from the platform is sniffed by content and scanned through file-service before it is written or stored; upload-internal scans it again (ADR-271)',
    },
  ],
  [
    'apps/claw-live-service/src/modules/processing/workers/hls-chunk-source.ts',
    {
      scans: [
        {
          scanSite: 'apps/claw-live-service/src/modules/processing/workers/hls-chunk-source.ts',
          needle: 'guard.assertMediaBytes(',
        },
        {
          // The scan comes before the segment is written to the disk.
          scanSite: 'apps/claw-live-service/src/modules/processing/workers/hls-chunk-source.ts',
          anchor: 'private async materialize(',
          window: 2_500,
          needle: 'guard.assertMediaBytes(',
          before: 'writeFile(',
        },
      ],
      reason:
        'Live HLS source: every segment fetched from the network, init segment included, is sniffed and scanned through file-service before it is written or ffmpeg decodes it',
    },
  ],
  [
    'apps/claw-live-service/src/modules/processing/workers/recorded-chunk-source.ts',
    {
      scans: [
        {
          scanSite:
            'apps/claw-live-service/src/modules/processing/workers/recorded-chunk-source.ts',
          anchor: 'private async assertScanned(',
          window: 1_500,
          needle: 'guard.assertMediaFile(',
        },
        {
          // The scan comes before ffprobe opens the file.
          scanSite:
            'apps/claw-live-service/src/modules/processing/workers/recorded-chunk-source.ts',
          anchor: 'private async ready(',
          window: 2_500,
          needle: 'this.assertScanned(',
          before: 'this.probeDuration(',
        },
      ],
      reason:
        'Live recorded video: the file yt-dlp downloaded is sniffed and scanned through file-service (up to 15,000,000 bytes through the base64 route, above that streamed to scan-stream up to 1.6 GB; a larger one is refused) before ffprobe or ffmpeg open it',
    },
  ],
  [
    'apps/claw-live-service/src/modules/file-scan/services/live-media-guard.service.ts',
    {
      scans: [
        {
          // A recording above the base64 route's limit is piped to ClamAV by file-service, never read whole.
          scanSite:
            'apps/claw-live-service/src/modules/file-scan/services/live-media-guard.service.ts',
          anchor: 'async assertMediaFile(',
          window: 3_000,
          needle: 'this.scanStreamed(',
        },
        {
          scanSite:
            'apps/claw-live-service/src/modules/file-scan/services/live-media-guard.service.ts',
          anchor: 'private async scanStreamed(',
          window: 1_200,
          needle: 'this.scanner.streamScan(',
        },
        {
          // The sniff of a streamed recording comes before the class it is declared as.
          scanSite:
            'apps/claw-live-service/src/modules/file-scan/services/live-media-guard.service.ts',
          anchor: 'private async classOf(',
          window: 900,
          needle: 'liveMediaSniff(',
          before: 'AUDIO_ONLY_CONTAINERS.includes(',
        },
      ],
      reason:
        'Live recordings above 15,000,000 bytes (up to 1,600,000,000): sniffed, then streamed to file-service scan-stream (ClamAV INSTREAM, constant memory); one stream scan in flight per process; no verdict is retried, never a pass',
    },
  ],
  [
    'apps/claw-workspace-service/src/modules/actions/services/workspace-action.service.ts',
    {
      scanSite:
        'apps/claw-workspace-service/src/modules/actions/services/workspace-action.service.ts',
      needle: 'assertUploadDraftClean(',
      reason:
        'drive upload actions carry base64 bytes in a JSON draft: scanned when the draft is stored and again when the action runs (the adapters scan again right before the relay)',
    },
  ],
  [
    'apps/claw-research-service/src/modules/search/adapters/generic-http.adapter.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-research-service/src/modules/search/utilities/provider-reply.utility.ts',
        needle: 'SEARCH_REPLY_MAX_BYTES',
      },
      reason:
        'custom search provider reply (GENERIC_HTTP): JSON text from an admin-declared public https host, read through readReplyBody (8 MiB cap), checked field by field against the row mapping, cut to a size, never stored as a file, never parsed as anything but JSON, never relayed',
    },
  ],
  [
    'apps/claw-research-service/src/modules/vendor-read/clients/actor-run.client.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-research-service/src/modules/vendor-read/constants/vendor-read.constants.ts',
        needle: 'ACTOR_DATASET_BODY_MAX_BYTES',
      },
      reason:
        'paid actor run (ACTOR_RUN, Deep research jobs only): the run and dataset replies are JSON text from an admin-declared https vendor host, each read through a byte-limited reader (256 KiB for control calls, 4 MiB for the dataset), parsed as JSON only, cut field by field, never stored as a file, never relayed; the vendor is sent only search words or a public link, never user bytes, and a media link in a reply is never downloaded',
    },
  ],
  [
    'apps/claw-research-service/src/modules/vendor-read/clients/mapped-read.client.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-research-service/src/modules/search/utilities/provider-reply.utility.ts',
        needle: 'SEARCH_REPLY_MAX_BYTES',
      },
      reason:
        'paid mapped read of public content (Serpent social endpoints, Deep research jobs only): JSON text from an admin-declared https vendor host, read through readReplyBody (8 MiB cap), parsed as JSON only, never stored as a file, never relayed; the vendor is sent only search words or a public link, and a media link in a reply is never downloaded',
    },
  ],
  [
    'apps/claw-research-service/src/modules/vendor-read/utilities/vendor-items.utility.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-research-service/src/modules/vendor-read/utilities/vendor-items.utility.ts',
        needle: 'textMaxChars',
      },
      reason:
        'every vendor reply item (search hit or link read) is checked field by field against the row mapping: text cut to the textMaxChars setting and stripped of control characters, links kept only as http(s) without a login, no media or file bytes kept, so hostile text stays data and never an instruction',
    },
  ],
  [
    'apps/claw-research-service/src/modules/vendor-read/services/platform-read.service.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-research-service/src/modules/platform-content/utilities/normalize-record.utility.ts',
        needle: 'normalizeRecord',
      },
      reason:
        'paid read of a public link in the platform-content chain (after our own server was refused, Deep research jobs only): the link is vetted public (no login or key-like part) before a vendor sees it, the answer is a text excerpt labelled as a vendor copy, then clamped and fence-proofed by normalizeRecord like every platform record; no bytes of the user are relayed and none are stored',
    },
  ],
  [
    'apps/claw-research-service/src/modules/free-discovery/utilities/free-source-http.utility.ts',
    {
      textOnly: true,
      cap: {
        file: 'apps/claw-research-service/src/modules/free-discovery/utilities/free-source-http.utility.ts',
        needle: 'readLimitedBody',
      },
      reason:
        'free public discovery sources (GDELT, Marginalia, Common Crawl index, Wayback CDX; Deep research jobs only): JSON text from one fixed https host each, on an exact host list, DNS-pinned, never redirected, read through readLimitedBody (the maxReplyBytes setting), parsed against a schema, then cut, stripped of markup and vetted (web address, no login, no private host, no duplicates) before the link joins the job; the sources are sent only search words and the host names of earlier results, never user bytes, and every page behind a link is read later through FetchService with its robots, SSRF and scan checks',
    },
  ],
]);
const ALL_ENTRIES = new Map([...ALLOW_LIST, ...UNDISCOVERED]);

// Entries that must exist whatever the discovery finds, so a regex that stops matching cannot silently
// shrink the guard. Each is an entry point the 2026-12-03 audit named.
const REQUIRED_ENTRIES = [
  `${FILES}/dto/upload-file.dto.ts`,
  `${FILES}/dto/chunked-upload.dto.ts`,
  `${FILES}/dto/extract-text.dto.ts`,
  `${FILES}/dto/transcribe-text.dto.ts`,
  `${FILES}/dto/transcribe-chunk.dto.ts`,
  `${FILES}/dto/transcribe-media.dto.ts`,
  `${FILES}/dto/scan-file.dto.ts`,
  `${FILES}/dto/store-image.dto.ts`,
  `${FILES}/controllers/files-internal.controller.ts`,
  `${FILES}/controllers/files.controller.ts`,
  'apps/claw-file-service/src/modules/artifacts/dto/publish-artifact.dto.ts',
  'apps/claw-live-service/src/app/live-api.bootstrap.ts',
  'apps/claw-plugin-service/src/modules/plugin-import/controllers/plugin-import.controller.ts',
  'apps/claw-workspace-service/src/modules/workspace/adapters/google-drive.adapter.ts',
  'apps/claw-workspace-service/src/modules/workspace/adapters/onedrive.adapter.ts',
  'apps/claw-workspace-service/src/modules/workspace/adapters/sharepoint.adapter.ts',
  'apps/claw-memory-service/src/modules/memory-portable/controllers/memory-portable.controller.ts',
  'apps/claw-memory-service/src/modules/context-pack-portable/controllers/context-pack-portable.controller.ts',
  'apps/claw-image-service/src/modules/image-generation/dto/generate-image.dto.ts',
];

const files = sourceFiles();
const hits = discover(files);
const hitNames = [...hits.keys()].sort();

test('finds the upload entry points across every service', () => {
  assert.ok(files.length > 1_000, `walked ${files.length} source files`);
  assert.ok(hitNames.length >= 20, `found ${hitNames.length} entry points`);
  for (const required of REQUIRED_ENTRIES) {
    assert.ok(
      hitNames.includes(required),
      `${required} was not discovered: the discovery has broken`,
    );
    assert.ok(ALLOW_LIST.has(required), `${required} must be listed`);
  }
});

test('every discovered entry point is listed with its scan site (rule 73)', () => {
  const unlisted = hitNames.filter((name) => !ALLOW_LIST.has(name));
  assert.deepEqual(
    unlisted.map((name) => `${name} (${hits.get(name).join(', ')})`),
    [],
    'a place that receives user bytes has no scan site: scan it (skills/add-an-upload-path.md), then list it',
  );
});

test('no allow-list entry is stale or without a reason', () => {
  for (const [name, entry] of ALL_ENTRIES) {
    assert.ok(exists(name), `stale allow-list entry, file gone: ${name}`);
    assert.ok(
      typeof entry.reason === 'string' && entry.reason.length >= 20,
      `${name} needs a real reason`,
    );
    if (entry.textOnly === true) {
      assert.ok(entry.cap?.file && entry.cap?.needle, `${name} is text-only and must name its cap`);
    } else {
      for (const scan of scansOf(entry)) {
        assert.ok(scan.scanSite && scan.needle, `${name} must name its scan site and needle`);
      }
    }
  }
  const discovered = new Set(hitNames);
  for (const name of ALLOW_LIST.keys()) {
    assert.ok(discovered.has(name), `stale allow-list entry, no longer an entry point: ${name}`);
  }
});

for (const [name, entry] of ALL_ENTRIES) {
  if (entry.textOnly === true) {
    test(`${name} is text only and its cap ${entry.cap.needle} still exists`, () => {
      assert.ok(exists(entry.cap.file), `cap file gone: ${entry.cap.file}`);
      assert.ok(
        stripComments(read(entry.cap.file)).includes(entry.cap.needle),
        `${entry.cap.file} no longer contains ${entry.cap.needle}: the body is unbounded`,
      );
    });
    continue;
  }
  for (const scan of scansOf(entry)) {
    test(`${name} is scanned in ${path.posix.basename(scan.scanSite)} (${scan.needle})`, () => {
      assert.ok(exists(scan.scanSite), `scan site gone: ${scan.scanSite}`);
      const source = stripComments(read(scan.scanSite));
      const window = scan.window ?? WINDOW;
      let haystack = source;
      if (scan.anchor !== undefined) {
        const at = source.indexOf(scan.anchor);
        assert.ok(at >= 0, `${scan.scanSite} has no ${scan.anchor}`);
        haystack = source.slice(at, at + window);
      }
      assert.ok(
        haystack.includes(scan.needle),
        `${scan.scanSite} does not contain ${scan.needle}${scan.anchor ? ` within ${String(window)} characters of ${scan.anchor}` : ''}: this entry point takes user bytes with no scan`,
      );
      if (scan.before !== undefined) {
        assert.ok(scan.anchor !== undefined, `${name}: a \`before\` check needs an anchor`);
        const scanned = haystack.indexOf(scan.needle);
        const used = haystack.indexOf(scan.before);
        assert.ok(used >= 0, `${scan.scanSite} has no ${scan.before} after ${scan.anchor}`);
        assert.ok(
          scanned < used,
          `${scan.scanSite}: ${scan.needle} must come BEFORE ${scan.before} in ${scan.anchor}: the bytes are used before they are scanned`,
        );
      }
    });
  }
}

// ---------------------------------------------------------------------------------------------------------
// One scanner implementation per trust zone, and production never turns it off.
// ---------------------------------------------------------------------------------------------------------
test('file-service refuses CLAMAV_ENABLED=false in production', () => {
  const fileServiceSrc = files.filter(({ name }) => name.startsWith('apps/claw-file-service/src/'));
  const guarded = fileServiceSrc.filter(({ source }) => {
    for (const match of source.matchAll(/CLAMAV_ENABLED/g)) {
      const around = source.slice(Math.max(0, match.index - 600), match.index + 600);
      if (/production/.test(around) && /throw|refine|superRefine|assert/.test(around)) return true;
    }
    return false;
  });
  assert.ok(
    guarded.length > 0,
    'no file in apps/claw-file-service/src ties CLAMAV_ENABLED to production with a refusal: the service can start with the scanner off',
  );
});

function inlineConfigFiles() {
  const out = [];
  const walk = (dir, accept) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, accept);
      else if (accept(entry.name)) out.push(path.relative(root, full).split(path.sep).join('/'));
    }
  };
  walk(path.join(root, 'docker'), (name) => /\.ya?ml$/.test(name));
  walk(path.join(root, 'scripts'), (name) => /^install\.(sh|ps1)$/.test(name));
  walk(path.join(root, '.github', 'workflows'), (name) => /\.ya?ml$/.test(name));
  for (const rel of ['.env.example', 'docker-compose.yml']) if (exists(rel)) out.push(rel);
  return out;
}

test('no compose file, installer, workflow or env example turns the scanner off', () => {
  const offenders = [];
  for (const rel of inlineConfigFiles()) {
    const text = read(rel);
    if (/CLAMAV_ENABLED\s*[:=]\s*['"]?\s*(false|0|no|off)\b/i.test(text)) offenders.push(rel);
  }
  assert.deepEqual(offenders, [], 'CLAMAV_ENABLED is false here: production refuses it (rule 73)');
});

test('production compose files give file-service the scanner it needs', () => {
  const prodServices = read('docker/docker-compose.prod.databases.yml');
  assert.match(prodServices, /^\s{2}clamav:/m, 'the production stack has no clamav service');
});

// ---------------------------------------------------------------------------------------------------------
// The edge cap of an upload route equals in the live config and in the distributed template.
// ---------------------------------------------------------------------------------------------------------
function locationCaps(text) {
  const caps = new Map();
  const opener = /\blocation\s+((?:[~^=*]+\s+)?\S+)\s*\{/g;
  for (const match of text.matchAll(opener)) {
    let depth = 1;
    let at = match.index + match[0].length;
    const start = at;
    while (depth > 0 && at < text.length) {
      const ch = text[at];
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      at += 1;
    }
    const block = text.slice(start, at);
    const cap = block.match(/client_max_body_size\s+(\S+?);/);
    if (cap) caps.set(match[1].trim(), cap[1]);
  }
  return caps;
}

const liveCaps = locationCaps(read('infra/nginx/locations.conf'));
const templateCaps = locationCaps(read('infra/nginx/nginx.distributed.conf.template'));

// Only routes that can carry file bytes: a cap on an admin JSON route is not an upload cap.
const UPLOAD_ROUTE =
  /(upload|chunk|artifact|files|attachment|highlight|import|audio|live|plugin|memor|image|video)/i;

test('every nginx upload location with its own body cap has the same cap in locations.conf and the template', () => {
  const keys = new Set(
    [...liveCaps.keys(), ...templateCaps.keys()].filter((key) => UPLOAD_ROUTE.test(key)),
  );
  const mismatches = [];
  for (const key of keys) {
    if (liveCaps.get(key) !== templateCaps.get(key)) {
      mismatches.push(
        `${key}: locations.conf=${liveCaps.get(key)} template=${templateCaps.get(key)}`,
      );
    }
  }
  assert.deepEqual(mismatches, []);
});

for (const [name, entry] of ALL_ENTRIES) {
  for (const expected of entry.nginx ?? []) {
    test(`${name} has the edge cap ${expected.cap} on ${expected.location} in both nginx configs`, () => {
      assert.equal(liveCaps.get(expected.location), expected.cap, 'infra/nginx/locations.conf');
      assert.equal(
        templateCaps.get(expected.location),
        expected.cap,
        'nginx.distributed.conf.template',
      );
    });
  }
}
