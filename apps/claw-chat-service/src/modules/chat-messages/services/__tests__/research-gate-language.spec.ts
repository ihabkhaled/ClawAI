import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { httpRequest } from '../../../../common/utilities';
import type * as CommonUtilities from '../../../../common/utilities';
import { runWithAppLanguage } from '../../utilities/app-language.utility';
import { ResearchGateService } from '../research-gate.service';

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof CommonUtilities>()),
  httpRequest: vi.fn(),
}));

const http = vi.mocked(httpRequest);
const HISTORY =
  'User: كام سعر تخزين 5 تيرا على جوجل كلاود؟\nAssistant: السعر حوالي 100 دولار في الشهر.';
const ARABIC = {
  thinking: 'المستخدم يسأل عن تخزين مؤقت وعايز سعر أقل من الحساب السابق.',
  narration: 'هبحث عن أسعار التخزين المؤقت على Google Cloud.',
};
const ENGLISH = {
  thinking: 'The user needs only 1 TB for a day, so the price will be lower.',
  narration: "I'll look up the price of short-term storage.",
};

/** The prompts sent to the planner model, newest last. */
function prompts(): string[] {
  return http.mock.calls.flatMap(([request]) => {
    const body = (request as { body?: { prompt?: string } }).body;
    return body?.prompt === undefined ? [] : [body.prompt];
  });
}

describe('ResearchGateService writes the work log in the language of the app', () => {
  let service: ResearchGateService;

  const answers = (reply: unknown): void => {
    http.mockImplementation(async (request) =>
      Promise.resolve(
        (request.url.includes('routing')
          ? {
              ok: true,
              status: 200,
              data: [{ provider: 'OLLAMA', modelAlias: 'planner', timeoutMs: 6000, maxTokens: 64 }],
            }
          : { ok: true, status: 200, data: { response: JSON.stringify(reply) } }) as never,
      ),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      OLLAMA_SERVICE_URL: 'http://ollama.test',
      ROUTING_SERVICE_URL: 'http://routing.test',
      PUBLIC_SITE_URL: 'https://claw.example',
    } as unknown as ReturnType<typeof AppConfig.get>);
    service = new ResearchGateService();
  });

  // The owner's screenshot, 2026-12-23: an English message after Arabic turns was planned in Arabic.
  it('drops Arabic lines on an English page and still searches', async () => {
    answers({ action: 'search', urls: [], query: 'temporary storage price', ...ARABIC });
    const plan = await runWithAppLanguage('en', async () =>
      service.plan('no they could be less, 1 TB', '', HISTORY),
    );
    expect(plan).toMatchObject({ action: 'search', query: 'temporary storage price' });
    expect(plan).toMatchObject({ thinking: '', narration: '' });
  });

  it('names the language last, after the earlier conversation and the message', async () => {
    answers({ action: 'answer', urls: [], query: null, ...ENGLISH });
    const plan = await runWithAppLanguage('en', async () =>
      service.plan('no they could be less, 1 TB', '', HISTORY),
    );
    expect(plan).toMatchObject(ENGLISH);
    const prompt = prompts().at(-1) ?? '';
    expect(prompt.trimEnd().split('\n').at(-1)).toContain(
      'write both in English, and only in English',
    );
    expect(prompt).not.toContain("in the user's language");
  });

  it('writes the lines after a crawl and after a search round in the same language', async () => {
    answers({
      needsSearch: true,
      query: 'gold price today',
      done: false,
      queries: ['new query'],
      ...ENGLISH,
    });
    const [followUp, gap] = await runWithAppLanguage('ar', async () =>
      Promise.all([
        service.followUpAfterCrawl('what is the price', 'pages'),
        service.gapCheck('what is the price', 'evidence', []),
      ]),
    );
    expect(followUp).toMatchObject({
      needsSearch: true,
      query: 'gold price today',
      thinking: '',
      narration: '',
    });
    expect(gap).toMatchObject({ done: false, queries: ['new query'], thinking: '', narration: '' });
    for (const prompt of prompts()) {
      expect(prompt.trimEnd().split('\n').at(-1)).toContain('write both in Arabic');
    }
  });
});
