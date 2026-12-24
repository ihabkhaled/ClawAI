// One new file through file-generation-service, the way chat asks for it. The content is yours: no model runs,
// except for --kind TRANSLATION, which asks chat-service (and here the scripted model).
//   node create.mjs --user 1 --format PDF --content-file report.md --out out/
//   node create.mjs --user 1 --format DOCX --kind TRANSLATION --source file.docx --lang fr --out out/
import { readFileSync } from 'node:fs';

import { refused, call, downloadGeneration, fail, pickUser, print, readArgs, service, upload, URLS } from './lib.mjs';

const args = readArgs(process.argv.slice(2));
if (args.format === undefined) {
  fail('create.mjs --user N --format PDF [--kind DOCUMENT|NICHE|VISUAL|PROJECT|TRANSLATION] [--content "..." | --content-file f] [--content-format json|md|txt|srt|vtt] [--source file | --source-id id] [--lang fr] [--project JSON] [--prompt "..."] [--name x] --out dir');
}

const user = pickUser(args.user);
const started = Date.now();
const content = args['content-file'] === undefined ? args.content : readFileSync(args['content-file'], 'utf8');
const optionalOf = (sourceFileId) => ({
  kind: args.kind,
  contentFormat: args['content-format'],
  sourceFileId,
  targetLanguage: args.lang,
  filename: args.name,
  project: args.project === undefined ? undefined : JSON.parse(args.project),
  content,
});

try {
  const sourceFileId = args.source === undefined ? args['source-id'] : await upload(user, args.source);
  const { generationId } = await call(`${URLS.generation}/internal/file-generations/generate`, {
    method: 'POST',
    headers: service(),
    body: {
      prompt: args.prompt ?? 'A file asked for by a tester',
      format: args.format.toUpperCase(),
      provider: args.provider ?? 'OLLAMA',
      model: args.model ?? 'gemma4:31b',
      userId: user.id,
      ...Object.fromEntries(Object.entries(optionalOf(sourceFileId)).filter(([, value]) => value !== undefined)),
    },
  });
  const { job, files } = await downloadGeneration(user, generationId, args.out ?? 'fstudio-out');
  const { status, errorCode, errorParams, lossNotes, resultInfo } = job;
  const ok = status === 'COMPLETED' && files.length > 0;
  print({ ok, ms: Date.now() - started, generationId, status, errorCode, errorParams, lossNotes, resultInfo, files });
  process.exitCode = ok ? 0 : 1;
} catch (error) {
  print({ ok: false, ms: Date.now() - started, httpStatus: error.status, error: error.message });
  process.exitCode = refused(error) ? 1 : 2;
}
