// One file operation through the real route chat uses: file-service -> convert worker -> verify -> scan -> store.
//   node transform.mjs --user 1 --in a.csv --to xlsx,json --out out/
//   node transform.mjs --user 1 --action edit --in photo.png --to png --ops '[{"type":"resize","width":200}]' --out out/
import { randomUUID } from 'node:crypto';

import { refused, call, downloadFile, fail, pickUser, print, readArgs, service, upload, URLS } from './lib.mjs';

const args = readArgs(process.argv.slice(2), ['in', 'ids', 'to']);
const usage =
  'transform.mjs --user N [--action convert|edit|archive|create] [--engine id] [--in files] [--ids fileIds] [--text "words" --text-format csv] --to formats [--ops JSON] [--secrets JSON] [--name x] [--locale ar] [--key id] --out dir';
if (args.to === undefined) fail(usage);

const user = pickUser(args.user);
const started = Date.now();
const fileIds = [...(args.ids ?? [])];

const bodyOf = () => ({
  userId: user.id,
  // A new key each time; pass --key twice to see that a repeat returns the same files and costs nothing.
  reservation: { userMessageId: args.key ?? `fstudio-${randomUUID()}`, operationIndex: 0, regenerateCounter: 0 },
  action: args.action ?? 'convert',
  ...(args.engine === undefined ? {} : { engine: args.engine }),
  sources: fileIds.map((fileId) => ({ fileId })),
  texts: args.text === undefined ? [] : [{ format: args['text-format'] ?? 'txt', content: args.text }],
  outputFormats: args.to,
  ops: args.ops === undefined ? [] : JSON.parse(args.ops),
  ...(args.name === undefined ? {} : { outputName: args.name }),
  ...(args.locale === undefined ? {} : { locale: args.locale }),
  ...(args.secrets === undefined ? {} : { secrets: JSON.parse(args.secrets) }),
});

try {
  for (const file of args.in ?? []) fileIds.push(await upload(user, file));
  const answer = await call(`${URLS.file}/internal/files/transform`, { method: 'POST', headers: service(), body: bodyOf() });
  const results = Array.isArray(answer) ? answer : answer.results;
  const files = [];
  for (const { outputs = [] } of results) {
    for (const { fileId, filename } of outputs) files.push(await downloadFile(user, fileId, filename, args.out ?? 'fstudio-out'));
  }
  const ok = results.every((result) => result.ok);
  print({ ok, ms: Date.now() - started, sourceFileIds: fileIds, results, files });
  process.exitCode = ok ? 0 : 1;
} catch (error) {
  print({ ok: false, ms: Date.now() - started, sourceFileIds: fileIds, httpStatus: error.status, error: error.message });
  process.exitCode = refused(error) ? 1 : 2;
}
