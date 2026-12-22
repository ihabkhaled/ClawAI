// The turns of the reported conversation (ADR-312), with file-service and the planner faked. Every
// password is made up.

import { vi } from 'vitest';
import type { CachedSettingsReader } from '@claw/shared-settings';
import {
  ArchiveOperationAction,
  ArchiveOutputFormat,
  ArchiveOutputProtection,
  ArchiveResultCode,
} from '@claw/shared-types';
import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { ArchiveTurnManager } from '../archive-turn.manager';
import { type ArchiveOperationClient } from '../../clients/archive-operation.client';
import { type ResearchGateService } from '../../services/research-gate.service';
import { redactArchiveHistory } from '../../utilities/archive-history.utility';
import {
  type ArchiveOperationResponse,
  type ArchiveStateResponse,
} from '../../types/archive-turn.types';

const PASSWORD = 'Made#up77';

const user = (content: string, fileIds?: string[]): ChatMessage =>
  ({
    role: MessageRole.USER,
    content,
    metadata: fileIds === undefined ? null : { fileIds },
  }) as unknown as ChatMessage;

const assistant = (code?: ArchiveResultCode): ChatMessage =>
  ({
    role: MessageRole.ASSISTANT,
    content: 'reply',
    metadata: code === undefined ? null : { archiveResult: { code } },
  }) as unknown as ChatMessage;

const LOCKED: ArchiveStateResponse = {
  isArchive: true,
  filename: 'Reports.7z',
  ingestionStatus: 'FAILED',
  locked: true,
};
const OPEN: ArchiveStateResponse = {
  isArchive: true,
  filename: 'plain.zip',
  ingestionStatus: 'COMPLETED',
  locked: false,
};

const delivered = (encrypted: boolean): ArchiveOperationResponse => ({
  code: ArchiveResultCode.DELIVERED,
  sourceFilename: 'Reports.7z',
  fileCount: 83,
  skippedCount: 0,
  skipped: [],
  sourcePasswordIndex: 0,
  sourceLocked: true,
  output: { fileId: 'out-1', filename: 'Reports.zip', sizeBytes: 10, encrypted },
});

describe('ArchiveTurnManager', () => {
  let state: ArchiveStateResponse;
  let answer: string | null;
  let result: ArchiveOperationResponse;
  let files: { state: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn> };
  let planner: { askPlanner: ReturnType<typeof vi.fn> };
  let manager: ArchiveTurnManager;

  beforeEach(() => {
    state = LOCKED;
    answer = null;
    result = delivered(false);
    files = {
      state: vi.fn(async (fileId: string) =>
        fileId === 'doc' ? { ...OPEN, isArchive: false } : state,
      ),
      run: vi.fn(async () => result),
    };
    planner = {
      askPlanner: vi.fn(async (_prompt: string, _min: number, parse: (raw: string) => unknown) =>
        answer === null ? null : parse(answer),
      ),
    };
    manager = new ArchiveTurnManager(
      files as unknown as ArchiveOperationClient,
      planner as unknown as ResearchGateService,
    );
  });

  const handle = (messages: ChatMessage[]): ReturnType<ArchiveTurnManager['handle']> =>
    manager.handle({ userId: 'u1', threadId: 't1', messages });
  const plannerPrompt = (): string => String(planner.askPlanner.mock.calls[0]?.[0]);
  const call = (): Record<string, unknown> =>
    files.run.mock.calls[0]?.[0] as Record<string, unknown>;

  describe('the password written in a whole sentence', () => {
    const SECRET = 'Z905@m31846';
    const run = async (messages: ChatMessage[]): Promise<void> => {
      await handle(messages);
      expect(call()['passwords']).toContain(SECRET);
      expect(call()).not.toHaveProperty('outputPassword');
      expect(plannerPrompt()).not.toContain(SECRET);
    };

    it('opens the archive on the first message', async () => {
      await run([
        user(
          `unzip this file please The 7zip archive is password-protected. here it is ${SECRET}`,
          ['arc'],
        ),
      ]);

      expect(call()).toMatchObject({
        action: ArchiveOperationAction.EXTRACT,
        protection: ArchiveOutputProtection.NONE,
      });
    });

    it('opens the archive for the Arabic sentence', async () => {
      await run([user(`الأرشيف محمي بكلمة مرور. اهي ${SECRET}`, ['arc'])]);

      expect(call()).toMatchObject({ protection: ArchiveOutputProtection.NONE });
    });

    it.each([
      `${SECRET} extract it`,
      `try ${SECRET}`,
      `use ${SECRET}`,
      `here you go: ${SECRET}`,
      `sure, ${SECRET}`,
      `الملف محمي بكلمة سر وهي ${SECRET}`,
    ])('opens the archive with the reply %s', async (reply) => {
      await handle([
        user('extract it', ['arc']),
        assistant(ArchiveResultCode.PASSWORD_REQUIRED),
        user(reply),
      ]);

      expect(call()['passwords']).toContain(SECRET);
    });

    it('still sends a question after the password question to the model', async () => {
      state = { ...LOCKED, ingestionStatus: 'COMPLETED' };
      answer = '{"action":"READ","newPassword":null}';
      result = { ...delivered(false), code: ArchiveResultCode.WRONG_PASSWORD };

      const outcome = await handle([
        user('what is in it?', ['arc']),
        assistant(ArchiveResultCode.PASSWORD_REQUIRED),
        user('what is in it, compared with python3?'),
      ]);

      expect(outcome?.reply).toBeNull();
    });
  });

  // Seen live: the planner once answered the reply with "lock the new zip with it".
  describe('the reply that opens the archive', () => {
    const replyTo = async (request: string): Promise<void> => {
      answer = '{"action":"REPACKAGE","newPassword":"SECRET_1","format":"ZIP"}';
      await handle([
        user(request, ['arc']),
        assistant(ArchiveResultCode.PASSWORD_REQUIRED),
        user(PASSWORD),
      ]);
    };

    it('does not lock the new zip with it', async () => {
      await replyTo('extract all of it into a zip');

      expect(call()['protection']).toBe(ArchiveOutputProtection.NONE);
      expect(call()).not.toHaveProperty('outputPassword');
    });

    it('keeps the protection the interrupted request asked for', async () => {
      await replyTo('zip it with a password');

      expect(call()['protection']).toBe(ArchiveOutputProtection.PASSWORD);
      expect(call()).not.toHaveProperty('outputPassword');
    });
  });

  describe('a new password is never a guess', () => {
    beforeEach(() => {
      state = OPEN;
    });

    it('makes an open zip "for Windows11", with no password at all', async () => {
      await handle([user('make it a zip for Windows11', ['arc'])]);

      expect(call()).toMatchObject({ protection: ArchiveOutputProtection.NONE, passwords: [] });
      expect(call()).not.toHaveProperty('outputPassword');
    });

    it.each([
      'make a zip with a password of your choice',
      'make a zip with password Blue Sky 2024',
    ])('asks for the password instead of guessing it from %s', async (message) => {
      await handle([user(message, ['arc'])]);

      expect(call()).toMatchObject({ protection: ArchiveOutputProtection.PASSWORD });
      expect(call()).not.toHaveProperty('outputPassword');
    });

    it('does not lock a zip with a word that only follows "password"', async () => {
      await handle([user('zip it and add password column to the export', ['arc'])]);

      expect(call()).not.toHaveProperty('outputPassword');
      expect(call()).toMatchObject({ passwords: [] });
    });

    it('does not set an unclear value the planner picked', async () => {
      answer = '{"action":"REPACKAGE","newPassword":"SECRET_1"}';

      await handle([user('make a zip with password Blue Sky 2024', ['arc'])]);

      expect(call()).not.toHaveProperty('outputPassword');
    });
  });

  describe('a question reaches the model', () => {
    it.each(['READ', 'NONE'])(
      'when part of the archive is locked and an earlier password was wrong (%s)',
      async (action) => {
        state = { ...LOCKED, ingestionStatus: 'COMPLETED' };
        answer = `{"action":"${action}","newPassword":null}`;
        result = { ...delivered(false), code: ArchiveResultCode.WRONG_PASSWORD };

        const outcome = await handle([
          user(`password ${PASSWORD}`, ['arc']),
          assistant(),
          user('what is in it, compared with python3?'),
        ]);

        expect(outcome?.reply).toBeNull();
      },
    );
  });

  it('tries no ordinary word as a password', async () => {
    await handle([
      user('fix utf8mb4 in user_id2, run python3 on Windows11', ['arc']),
      user('now make it .zip'),
    ]);

    expect(call()).toMatchObject({ passwords: [] });
  });

  describe('registry settings', () => {
    const withSettings = (values: Record<string, number>): ArchiveTurnManager =>
      new ArchiveTurnManager(
        files as unknown as ArchiveOperationClient,
        planner as unknown as ResearchGateService,
        {
          get: (definition: { key: string; default: number }) =>
            values[definition.key] ?? definition.default,
        } as unknown as CachedSettingsReader,
      );
    const run = (values: Record<string, number>, messages: ChatMessage[]) =>
      withSettings(values).handle({ userId: 'u1', threadId: 't1', messages });

    it('gives the state call and the planner the changed numbers', async () => {
      await run(
        { 'chat.archiveStateTimeoutMs': 2_000, 'chat.archivePlannerMinOutputTokens': 300 },
        [user('make it a zip', ['arc'])],
      );

      expect(files.state).toHaveBeenCalledWith('arc', 'u1', 2_000);
      expect(planner.askPlanner.mock.calls[0]?.[1]).toBe(300);
    });

    it('stops looking after the changed number of files', async () => {
      const messages = [user('the archive', ['arc']), user('and this', ['doc'])];

      expect(await run({ 'chat.archiveLookupMaxFiles': 1 }, messages)).toBeNull();
      expect(await run({ 'chat.archiveLookupMaxFiles': 2 }, messages)).not.toBeNull();
    });

    it('reads passwords only from the changed number of earlier messages', async () => {
      const messages = [
        user(`password ${PASSWORD}`, ['arc']),
        user('one moment'),
        user('now make it .zip'),
      ];

      await run({ 'chat.archiveHistoryMessages': 1 }, messages);
      expect(files.run.mock.calls[0]?.[0]).toMatchObject({ passwords: [] });
      await run({ 'chat.archiveHistoryMessages': 2 }, messages);
      expect(files.run.mock.calls[1]?.[0]).toMatchObject({ passwords: [PASSWORD] });
    });

    it('waits for ingestion no longer than the changed wait, polling at the changed pace', async () => {
      state = { ...LOCKED, ingestionStatus: 'PROCESSING' };

      await run({ 'chat.archiveIngestionPollMs': 1, 'chat.archiveIngestionWaitMs': 20 }, [
        user(`extract it, password ${PASSWORD}`, ['arc']),
      ]);

      expect(files.state.mock.calls.length).toBeGreaterThan(1);
      expect(files.run).toHaveBeenCalledTimes(1);
    });
  });

  it('does nothing in a thread with no archive', async () => {
    expect(await handle([user('hello'), user('summarise it', ['doc'])])).toBeNull();
    expect(planner.askPlanner).not.toHaveBeenCalled();
  });

  it('turns "make it .zip" into a re-pack with the password typed earlier', async () => {
    answer = '{"action":"REPACKAGE","newPassword":null}';

    const outcome = await handle([
      user(`open it, password ${PASSWORD}`, ['arc']),
      assistant(),
      user('now make it .zip'),
    ]);

    expect(call()).toMatchObject({
      fileId: 'arc',
      action: ArchiveOperationAction.REPACKAGE,
      protection: ArchiveOutputProtection.NONE,
      passwords: [PASSWORD],
    });
    expect(plannerPrompt()).not.toContain(PASSWORD);
    expect(plannerPrompt()).toContain('SECRET_1');
    expect(outcome?.reply?.response.content).toContain('Here is Reports.zip: 83 files');
    expect(outcome?.reply?.response.content).not.toContain(PASSWORD);
    expect(outcome?.reply?.metadata).toMatchObject({
      archiveResult: { code: ArchiveResultCode.DELIVERED, outputName: 'Reports.zip' },
      deliveredFileIds: ['out-1'],
    });
  });

  it('protects a plain zip with the password written in the request', async () => {
    state = OPEN;
    result = delivered(true);
    answer = '{"action":"REPACKAGE","newPassword":null}';

    await handle([user(`extract all and give a new zip with password (${PASSWORD})`, ['arc'])]);

    expect(call()).toMatchObject({
      protection: ArchiveOutputProtection.PASSWORD,
      outputPassword: PASSWORD,
    });
  });

  it('sends no new password, never an open zip, when one was asked but not given', async () => {
    state = OPEN;
    answer = '{"action":"REPACKAGE","newPassword":"UNSPECIFIED"}';

    await handle([user('zip it again with a password', ['arc'])]);

    expect(call()).toMatchObject({ protection: ArchiveOutputProtection.PASSWORD });
    expect(call()).not.toHaveProperty('outputPassword');
  });

  it('takes a one-word reply as the password that was asked for', async () => {
    answer = '{"action":"EXTRACT","newPassword":null}';

    await handle([
      user('extract it', ['arc']),
      assistant(ArchiveResultCode.PASSWORD_REQUIRED),
      user('harbour'),
    ]);

    expect(call()).toMatchObject({
      action: ArchiveOperationAction.EXTRACT,
      passwords: ['harbour'],
    });
  });

  it('keeps the earlier request when no planner model answers', async () => {
    await handle([
      user('make it a new zip', ['arc']),
      assistant(ArchiveResultCode.WRONG_PASSWORD),
      user(PASSWORD),
    ]);

    expect(call()).toMatchObject({ action: ArchiveOperationAction.REPACKAGE });
  });

  it('still makes the zip after a wrong guess, when no planner model answers', async () => {
    await handle([
      user('make it a zip', ['arc']),
      assistant(ArchiveResultCode.PASSWORD_REQUIRED),
      user('nope123'),
      assistant(ArchiveResultCode.WRONG_PASSWORD),
      user(PASSWORD),
    ]);

    expect(call()).toMatchObject({ action: ArchiveOperationAction.REPACKAGE });
  });

  it('asks file-service for the format the planner named', async () => {
    answer = '{"action":"REPACKAGE","newPassword":null,"format":"7Z","windowsCompatible":false}';

    await handle([user('make it 7z', ['arc'])]);

    expect(call()).toMatchObject({ format: ArchiveOutputFormat.SEVEN_ZIP });
    expect(call()).not.toHaveProperty('windowsCompatible');
  });

  it.each([
    ArchiveResultCode.OUTPUT_FORMAT_UNSUPPORTED,
    ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED,
  ])('repeats the request in the picked format after %s, without a planner model', async (code) => {
    state = OPEN;

    await handle([
      user(`make it a rar with password ${PASSWORD}`, ['arc']),
      assistant(code),
      user('7z'),
    ]);

    expect(call()).toMatchObject({
      action: ArchiveOperationAction.REPACKAGE,
      format: ArchiveOutputFormat.SEVEN_ZIP,
      protection: ArchiveOutputProtection.PASSWORD,
      outputPassword: PASSWORD,
    });
  });

  it('says a locked archive needs its password, and calls no model to answer', async () => {
    answer = '{"action":"READ","newPassword":null}';
    result = { ...delivered(false), code: ArchiveResultCode.PASSWORD_REQUIRED, output: undefined };

    const outcome = await handle([user('what is in this?', ['arc'])]);

    expect(call()).toMatchObject({ action: ArchiveOperationAction.UNLOCK });
    expect(outcome?.reply?.response.content).toContain('No file was made');
    expect(outcome?.reply?.metadata).not.toHaveProperty('deliveredFileIds');
  });

  it('unlocks and lets the model read when the question is about the contents', async () => {
    answer = '{"action":"READ","newPassword":null}';
    result = { ...delivered(false), code: ArchiveResultCode.UNLOCKED, output: undefined };

    const outcome = await handle([
      user('here is a file', ['arc']),
      assistant(ArchiveResultCode.PASSWORD_REQUIRED),
      user(`password is ${PASSWORD}`),
    ]);

    expect(outcome).toMatchObject({ reply: null, fileIds: ['arc'] });
  });

  it('leaves an unrelated turn to the normal pipeline, with the password still hidden', async () => {
    answer = '{"action":"NONE","newPassword":null}';
    const messages = [user(`password ${PASSWORD}`, ['arc']), user('what is 2+2?')];

    const outcome = await handle(messages);

    expect(files.run).not.toHaveBeenCalled();
    expect(outcome?.reply).toBeNull();
    expect(redactArchiveHistory(messages)[0]?.content).toBe('password [password hidden]');
  });

  it.each(Object.values(ArchiveResultCode))('words %s without claiming a file', async (code) => {
    answer = '{"action":"REPACKAGE","newPassword":null}';
    result = { ...delivered(false), code, output: undefined, reasonCode: 'SOME_REASON' };

    const outcome = await handle([user('zip it', ['arc'])]);
    const content = outcome?.reply?.response.content ?? '';

    expect(content).not.toBe('');
    expect(content).not.toMatch(/generating/iu);
    expect(outcome?.reply?.metadata).not.toHaveProperty('deliveredFileIds');
  });
});
