import type { ExecutionContext } from '@nestjs/common';
import { defer, lastValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { currentAppLanguage } from '../../../modules/chat-messages/utilities/app-language.utility';
import { buildUserMessageMetadata } from '../../../modules/chat-messages/utilities/user-message-metadata.utility';
import { AppLanguageInterceptor } from '../app-language.interceptor';

const contextOf = (type: string, headers: Record<string, string>): ExecutionContext =>
  ({
    getType: () => type,
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  }) as unknown as ExecutionContext;

const seenBy = async (context: ExecutionContext): Promise<unknown> =>
  lastValueFrom(
    new AppLanguageInterceptor().intercept(context, {
      handle: () =>
        defer(async () => {
          await Promise.resolve();
          return {
            language: currentAppLanguage(),
            metadata: buildUserMessageMetadata({ threadId: 't', content: 'hi' }, null),
          };
        }),
    }),
  );

describe('AppLanguageInterceptor', () => {
  it('carries the language of the page through the request and onto the stored message', async () => {
    await expect(seenBy(contextOf('http', { 'accept-language': 'ar' }))).resolves.toEqual({
      language: 'ar',
      metadata: { appLanguage: 'ar' },
    });
    expect(currentAppLanguage()).toBeUndefined();
  });

  it('knows no language without the header', async () => {
    await expect(seenBy(contextOf('http', {}))).resolves.toEqual({
      language: undefined,
      metadata: undefined,
    });
  });

  it('leaves work that is not a request alone', async () => {
    const result = new AppLanguageInterceptor().intercept(contextOf('rpc', {}), {
      handle: () => of('done'),
    });
    await expect(lastValueFrom(result)).resolves.toBe('done');
  });
});
