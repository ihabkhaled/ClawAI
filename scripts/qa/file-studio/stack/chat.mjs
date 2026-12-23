// One chat turn as a user makes it: upload, send, wait for the answer, download what it brought.
//   node chat.mjs --user 3 --text "png please" --in photo.jpg --out out/
//   node chat.mjs --user 3 --text "صغرها" --thread <threadId of the last answer> --out out/
import { refused, call, bearer, downloadFile, downloadGeneration, fail, pickUser, print, readArgs, sleep, upload, URLS } from './lib.mjs';

const args = readArgs(process.argv.slice(2), ['in']);
const usage =
  'chat.mjs --user N --text "message" [--in files] [--thread id] [--plan JSON] [--model PROVIDER/model] [--wait seconds] [--verbose] --out dir';
if (args.text === undefined && args.in === undefined) fail(usage);

const user = pickUser(args.user);
const headers = bearer(user);
const text = args.text ?? '';
const started = Date.now();
const startedIso = new Date(started - 5000).toISOString(); // the fake's clock may be a little behind
const waitMs = Number(args.wait ?? 240) * 1000;

/** Every message of the thread, oldest first. */
async function messagesOf(threadId) {
  const page = await call(`${URLS.chat}/chat-messages/thread/${encodeURIComponent(threadId)}?limit=50`, { headers });
  const rows = Array.isArray(page) ? page : (page.data ?? page.items ?? []);
  return rows.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** The first assistant message after ours: chat stores it once the turn is over. */
async function answerAfter(threadId, userMessageId) {
  while (Date.now() - started < waitMs) {
    const rows = await messagesOf(threadId);
    const at = rows.findIndex(({ id }) => id === userMessageId);
    const answer = rows.slice(at + 1).find(({ role }) => role === 'ASSISTANT');
    if (at >= 0 && answer !== undefined) return answer;
    await sleep(700);
  }
  return null;
}

/** Everything an answer hands over: converted files, delivered files, rendered files. */
async function filesOf(answer, dir) {
  const metadata = answer.metadata ?? {};
  const known = new Map();
  for (const { outputs = [] } of metadata.fileTransform?.results ?? []) {
    for (const { fileId, filename } of outputs) known.set(fileId, filename);
  }
  for (const fileId of metadata.deliveredFileIds ?? []) if (!known.has(fileId)) known.set(fileId, null);
  const files = [];
  for (const [fileId, filename] of known) {
    const name = filename ?? (await call(`${URLS.file}/files/${encodeURIComponent(fileId)}`, { headers })).filename;
    files.push({ fileId, ...(await downloadFile(user, fileId, name, dir)) });
  }
  const jobs = [];
  if (metadata.type === 'file_generation' && typeof metadata.generationId === 'string') {
    const made = await downloadGeneration(user, metadata.generationId, dir);
    const { id, status, errorCode, errorParams, lossNotes, resultInfo } = made.job;
    jobs.push({ id, status, errorCode, errorParams, lossNotes, resultInfo });
    files.push(...made.files);
  }
  return { files, jobs };
}

try {
  if (args.plan !== undefined) {
    await call(`${URLS.fake}/__fake/plan`, { method: 'POST', body: { message: text, plan: JSON.parse(args.plan) } });
  }
  const threadId = args.thread ?? (await call(`${URLS.chat}/chat-threads`, { method: 'POST', headers, body: { title: 'File studio test' } })).id;
  const fileIds = [];
  for (const file of args.in ?? []) fileIds.push(await upload(user, file));
  const slash = String(args.model ?? '').indexOf('/');
  const picked = slash > 0 ? { routingMode: 'MANUAL_MODEL', provider: args.model.slice(0, slash), model: args.model.slice(slash + 1) } : { routingMode: 'AUTO' };
  const sent = await call(`${URLS.chat}/chat-messages`, {
    method: 'POST',
    headers,
    body: { threadId, content: text, ...picked, ...(fileIds.length > 0 ? { fileIds } : {}) },
  });
  const answer = await answerAfter(threadId, sent.id);
  if (answer === null) {
    print({ ok: false, error: `No answer within ${String(waitMs / 1000)} s`, threadId, userMessageId: sent.id, fileIds });
    process.exit(2);
  }
  const { files, jobs } = await filesOf(answer, args.out ?? 'fstudio-out');
  const plans = await call(`${URLS.fake}/__fake/log?lane=planner&last=400`);
  const plan = plans.findLast(({ at, message }) => at >= startedIso && (message === text.trim() || message === text));
  const metadata = answer.metadata ?? {};
  const cards = Object.fromEntries(['fileTurn', 'fileTransform', 'fileDelete', 'fileSend', 'error', 'errorCode'].filter((key) => metadata[key] !== undefined).map((key) => [key, metadata[key]]));
  const ok = jobs.every(({ status }) => status === 'COMPLETED') && (metadata.fileTransform?.results ?? []).every((result) => result.ok);
  if (!ok) process.exitCode = 1;
  print({
    // A finished turn. Whether it is the RIGHT turn is for the tester: read reply, files and cards.
    ok,
    outcome: files.length > 0 ? `${String(files.length)} file(s)` : 'words only, no file',
    ms: Date.now() - started,
    threadId,
    userMessageId: sent.id,
    fileIds,
    plannedBy: plan?.by ?? 'no planner call seen (cache, or the turn never asked)',
    plan: plan?.answer,
    answer: { id: answer.id, provider: answer.provider, model: answer.model, reply: answer.content },
    files,
    jobs,
    ...(args.verbose === true ? { metadata } : { cards }),
  });
} catch (error) {
  print({ ok: false, ms: Date.now() - started, httpStatus: error.status, error: error.message });
  process.exitCode = refused(error) ? 1 : 2;
}
