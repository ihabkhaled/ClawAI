// Many users asking for one small conversion each in the same second, on the endpoint chat calls.
//   node same-second.mjs --in photo.png --to jpg --requests 24 [--users 4,5,6]
// The requests go round the users, so more requests than users means repeated users.
import { randomUUID } from 'node:crypto';

import { call, fail, pickUser, print, readArgs, readUsers, service, upload, URLS } from './lib.mjs';

const args = readArgs(process.argv.slice(2), ['users']);
if (args.in === undefined || args.to === undefined || args.requests === undefined) {
  fail('same-second.mjs --in file --to format --requests N [--users 1,2,3]');
}
const numbers = args.users ?? readUsers().filter(({ n }) => n > 0).map(({ n }) => n);
const users = numbers.slice(0, Number(args.requests)).map((n) => pickUser(n));
const fileIds = new Map();
// One after another: the uploads are not what is measured.
for (const user of users) fileIds.set(user.n, await upload(user, args.in));

const started = Date.now();
async function ask(user) {
  const reservation = { userMessageId: `fstudio-${randomUUID()}`, operationIndex: 0, regenerateCounter: 0 };
  const body = {
    userId: user.id,
    reservation,
    action: 'convert',
    sources: [{ fileId: fileIds.get(user.n) }],
    outputFormats: [args.to],
  };
  const said = await call(`${URLS.file}/internal/files/transform`, { method: 'POST', headers: service(), body }).then(
    ({ results: [result] }) => (result.ok ? 'done' : `${result.errorCode} ${JSON.stringify(result.errorParams ?? {})}`),
    (error) => `broken: ${error.message}`,
  );
  return { user: user.n, said, ms: Date.now() - started };
}
const answers = await Promise.all(
  Array.from({ length: Number(args.requests) }, (_, index) => ask(users[index % users.length])),
);
const took = answers.filter(({ said }) => said === 'done').map(({ ms }) => ms).toSorted((a, b) => a - b);
const other = Object.groupBy(answers.filter(({ said }) => said !== 'done'), ({ said }) => said);
print({
  requests: answers.length,
  users: users.length,
  done: took.length,
  notDone: Object.fromEntries(Object.entries(other).map(([said, list]) => [said, list.length])),
  firstMs: took.at(0),
  middleMs: took.at(Math.floor(took.length / 2)),
  longestMs: Math.max(...answers.map(({ ms }) => ms)),
});
process.exitCode = took.length === answers.length ? 0 : 1;
