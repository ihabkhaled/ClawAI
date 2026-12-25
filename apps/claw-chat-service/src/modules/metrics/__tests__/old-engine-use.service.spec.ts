import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ClientSurface } from '@claw/shared-types';
import { firstValueFrom, Observable } from 'rxjs';

import { ClientSurfaceInterceptor } from '../../../app/interceptors/client-surface.interceptor';
import { OldEngineEvent } from '../../../common/enums/old-engine-event.enum';
import { ThreadOrigin } from '../../../generated/prisma';
import { ChatMessagesRepository } from '../../chat-messages/repositories/chat-messages.repository';
import { ChatMessagesService } from '../../chat-messages/services/chat-messages.service';
import {
  currentClientVersion,
  runWithClientSurface,
} from '../../chat-messages/utilities/client-surface.utility';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { ChatMediaMetricsService } from '../services/chat-media-metrics.service';
import { OldEngineUseService } from '../services/old-engine-use.service';

const TURNS = 'claw_chat_old_engine_agent_turns_total';

function build(): { use: OldEngineUseService; metrics: ChatMediaMetricsService } {
  const metrics = new ChatMediaMetricsService();
  return { use: new OldEngineUseService(metrics), metrics };
}

function inertDouble(): object {
  return new Proxy(
    {},
    {
      get: (_target, property) =>
        property === 'then' ? undefined : vi.fn().mockResolvedValue(undefined),
    },
  );
}

describe('who still uses the old chat engine', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reads zero for both coding-agent apps before anyone used it', () => {
    const text = build().metrics.render();

    expect(text).toContain(`${TURNS}{surface="VSCODE",client_version="unreported"} 0`);
    expect(text).toContain(`${TURNS}{surface="CLI",client_version="unreported"} 0`);
    expect(text).toContain(
      'claw_chat_old_engine_agent_compare_total{surface="CLI",client_version="unreported"} 0',
    );
  });

  it('counts the editor, and logs only the event, the app and the version', () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(vi.fn());
    const { use, metrics } = build();

    runWithClientSurface(
      ClientSurface.VSCODE,
      () => use.record(OldEngineEvent.TURN, ThreadOrigin.CODING_AGENT),
      '1.152.0',
    );

    expect(metrics.render()).toContain(`${TURNS}{surface="VSCODE",client_version="1.152.0"} 1`);
    expect(log).toHaveBeenCalledWith(
      'old-engine-use event=turn surface=VSCODE client_version=1.152.0',
    );
  });

  it('counts an agent thread from a sign-in that named no app, and ignores the web app', () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(vi.fn());
    const { use, metrics } = build();

    use.record(OldEngineEvent.TURN, ThreadOrigin.CODING_AGENT_CLI);
    runWithClientSurface(ClientSurface.WEB, () =>
      use.record(OldEngineEvent.TURN, ThreadOrigin.WEB),
    );

    const text = metrics.render();
    expect(text).toContain(`${TURNS}{surface="UNKNOWN",client_version="unreported"} 1`);
    expect(text).not.toContain('surface="WEB"');
  });

  it('turns a version that is not one, and one too many, into "other"', () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(vi.fn());
    const { use, metrics } = build();
    const send = (version: string): void =>
      runWithClientSurface(
        ClientSurface.CLI,
        () => use.record(OldEngineEvent.TURN, ThreadOrigin.WEB),
        version,
      );

    send('me@example.org" } 9');
    for (let patch = 0; patch < 100; patch += 1) send(`9.9.${String(patch)}`);

    const series = metrics
      .render()
      .split('\n')
      .filter((line) => line.startsWith(`${TURNS}{surface="CLI"`));
    expect(series.length).toBeLessThanOrEqual(41);
    expect(metrics.render()).not.toContain('example.org');
  });

  it('takes the version from the request header', async () => {
    const context = {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({
          user: { clientSurface: 'CLI' },
          header: (name: string) => (name === 'x-claw-client-version' ? '1.152.0' : undefined),
        }),
      }),
    };
    const handler = {
      handle: () =>
        new Observable<unknown>((subscriber) => {
          subscriber.next(currentClientVersion());
          subscriber.complete();
        }),
    };

    await expect(
      firstValueFrom(new ClientSurfaceInterceptor().intercept(context as never, handler)),
    ).resolves.toBe('1.152.0');
  });

  it('is recorded by a send, before anything can refuse it', async () => {
    const use = { record: vi.fn() };
    const moduleReference = await Test.createTestingModule({
      providers: [
        ChatMessagesService,
        {
          provide: ChatThreadsRepository,
          useValue: {
            findById: vi
              .fn()
              .mockResolvedValue({ id: 't', userId: 'u1', origin: ThreadOrigin.CODING_AGENT }),
          },
        },
        { provide: ChatMessagesRepository, useValue: {} },
        { provide: OldEngineUseService, useValue: use },
      ],
    })
      .useMocker(() => inertDouble())
      .compile();

    await moduleReference
      .get(ChatMessagesService)
      .createMessage('u1', { threadId: 't', content: 'hi' } as never, 'token')
      .catch(vi.fn());

    expect(use.record).toHaveBeenCalledWith(OldEngineEvent.TURN, ThreadOrigin.CODING_AGENT);
  });
});
