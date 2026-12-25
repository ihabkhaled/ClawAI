import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { discover, ENTRIES, NOT_ENTRIES, problems } from '../old-engine-entries.mjs';

const CHAT = 'apps/claw-chat-service/src/modules/chat-messages';

function repository(files) {
  const root = mkdtempSync(join(tmpdir(), 'old-engine-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

function inside(files, check) {
  const root = repository(files);
  try {
    check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the old engine has exactly the listed ways in, and the agent ones are counted', () => {
  assert.deepEqual(problems(), []);
});

test('every listed entry says who reaches it', () => {
  for (const [key, entry] of Object.entries(ENTRIES)) {
    assert.match(entry.who, /^(?:agent|web|shared)$/u, key);
    if (entry.who === 'agent') assert.ok(entry.counted, `${key} has no counter`);
  }
});

test('a new route, queue publish, model call or HTTP send fails', () => {
  inside(
    {
      [`${CHAT}/controllers/new.controller.ts`]:
        "@Controller('chat-messages')\nclass A {\n  @Post('quick')\n  async quick() {}\n}\n",
      [`${CHAT}/services/new.service.ts`]:
        'class B {\n  private async sneak(): Promise<void> {\n    await this.rabbit.publish(\n      EventPattern.MESSAGE_CREATED, {});\n    await this.execution?.execute({});\n  }\n}\n',
      [`${CHAT}/consumers/job.ts`]:
        'class C {\n  async run(): Promise<void> {\n    await this.chatMessagesService.createMessage(a, b, c);\n  }\n}\n',
      'apps/claw-other-service/src/client.ts':
        'export const URL = `${base}/api/v1/chat-messages`;\n',
    },
    (root) => {
      assert.deepEqual(discover(root), [
        `call createMessage ${CHAT}/consumers/job.ts#run`,
        `execute ${CHAT}/services/new.service.ts#sneak`,
        'http apps/claw-other-service/src/client.ts',
        `publish MESSAGE_CREATED ${CHAT}/services/new.service.ts#sneak`,
        `route POST chat-messages/quick ${CHAT}/controllers/new.controller.ts`,
      ]);
      assert.equal(problems(root, {}).length, 5);
    },
  );
});

test('a comment, a test file and a Runtime V2 route are not entries', () => {
  inside(
    {
      [`${CHAT}/controllers/run.controller.ts`]:
        "@Controller('chat-messages/runtime/runs')\nclass A {\n  @Post()\n  start() {}\n}\n// this.execution.execute(\n",
      [`${CHAT}/__tests__/x.spec.ts`]: 'this.execution.execute({});\n',
      'apps/claw-other-service/src/note.ts': "/* POST '/chat-messages' */\n",
    },
    (root) => assert.deepEqual(discover(root), []),
  );
  assert.ok(NOT_ENTRIES.has('chat-messages/runtime/runs'));
});

test('a listed entry that is gone, and a send that stopped counting, both fail', () => {
  inside(
    {
      [`${CHAT}/services/chat-messages.service.ts`]:
        'class S {\n  async createMessage() {\n    return 1;\n  }\n  other() {\n    this.noteOldEngineUse(1);\n  }\n}\n',
    },
    (root) => {
      assert.deepEqual(
        problems(root, { 'execute gone#x': { who: 'agent', counted: 'createMessage' } }),
        [
          'listed but no longer in the code, remove the line: execute gone#x',
          'createMessage no longer counts coding-agent use (execute gone#x)',
        ],
      );
    },
  );
});
