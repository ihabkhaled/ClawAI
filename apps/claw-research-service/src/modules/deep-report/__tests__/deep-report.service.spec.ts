import { ResearchJobStatus } from '../../../generated/prisma';
import { DeepReportService } from '../services/deep-report.service';
import { DeepReportTranslationService } from '../services/deep-report-translation.service';
import { ReportTranslationClaim } from '../enums/report-translation-claim.enum';

const JOB = {
  id: 'job-1',
  userId: 'owner',
  status: ResearchJobStatus.COMPLETED,
  reportMarkdown: 'Found in 2026 [1].',
  reportRevision: 0,
  finishedAt: new Date(),
};
const CHOICE = {
  connector: 'OPENAI',
  model: 'cheap',
  style: 'openai',
  inputPerMillionMicroUsd: 100_000,
  outputPerMillionMicroUsd: 400_000,
};

/** Every setting answers its default unless the test says otherwise. */
const readerOf = (over: Record<string, unknown> = {}) => ({
  get: (definition: { key: string; default: unknown }) =>
    over[definition.key] ?? definition.default,
});
const ON = { 'research.deepReport.translationEnabled': true };

function build(job: Record<string, unknown> | null = JOB, settings: Record<string, unknown> = ON) {
  const order: string[] = [];
  const jobs = {
    findOwned: vi.fn(async (_id: string, userId: string) => (userId === 'owner' ? job : null)),
  };
  const reports = {
    saveRevision: vi.fn(async () => true),
    listRevisions: vi.fn(async () => []),
    findRevision: vi.fn(async () => null),
    findTranslation: vi.fn(async () => null),
    claimTranslation: vi.fn(async (_input: { heldMicroUsd: number }) => {
      order.push('hold');
      return { claim: ReportTranslationClaim.CLAIMED, translationId: 't1', spendId: 's1' };
    }),
    stillClaimed: vi.fn(async () => true),
    finishTranslation: vi.fn(async (_input: { markdown: string | null; costMicroUsd: number }) => {
      order.push('settle');
    }),
  };
  const models = {
    candidate: vi.fn(async () => ({ provider: 'OPENAI', modelAlias: 'cheap' })),
    choice: vi.fn(async () => CHOICE),
    connection: vi.fn(async () => ({ apiKey: 'k', baseUrl: 'https://model.invalid' })),
    complete: vi.fn(async () => {
      order.push('call');
      return {
        content: '{"translation":"Gefunden 2026 [1]."}',
        inputTokens: 10,
        outputTokens: 10,
        sent: true,
      };
    }),
  };
  const reader = readerOf(settings);
  const service = new DeepReportService(jobs as never, reports as never, reader as never);
  const translations = new DeepReportTranslationService(
    jobs as never,
    reports as never,
    models as never,
    reader as never,
    { read: vi.fn(async () => null), write: vi.fn(async () => undefined) } as never,
  );
  return { service, translations, jobs, reports, models, order };
}

describe('the owner of a report', () => {
  it('is the only one who can read, edit or translate it', async () => {
    const { service, translations, reports, models } = build();
    await expect(service.view('other', 'job-1')).rejects.toMatchObject({ status: 404 });
    await expect(
      service.save('other', 'job-1', { markdown: 'x', baseRevision: 0 }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(service.revision('other', 'job-1', 0)).rejects.toMatchObject({ status: 404 });
    await expect(translations.request('other', 'job-1', 'de')).rejects.toMatchObject({
      status: 404,
    });
    await expect(translations.get('other', 'job-1', 'de')).rejects.toMatchObject({ status: 404 });
    expect(reports.saveRevision).not.toHaveBeenCalled();
    expect(models.complete).not.toHaveBeenCalled();
  });

  it.each([
    ['still running', { ...JOB, status: ResearchJobStatus.RUNNING }],
    ['without a written report', { ...JOB, reportMarkdown: null }],
  ])('cannot edit or translate a job %s', async (_name, job) => {
    const { service, translations, models } = build(job);
    await expect(
      service.save('owner', 'job-1', { markdown: 'x', baseRevision: 0 }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(translations.request('owner', 'job-1', 'de')).rejects.toMatchObject({
      status: 409,
    });
    expect(models.complete).not.toHaveBeenCalled();
  });
});

describe('an edit', () => {
  it('is refused when another edit came first', async () => {
    const { service, reports } = build();
    reports.saveRevision.mockResolvedValue(false);
    await expect(
      service.save('owner', 'job-1', { markdown: 'new', baseRevision: 0 }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('is refused past the most versions a report may have', async () => {
    const { service, reports } = build({ ...JOB, reportRevision: 50 });
    await expect(
      service.save('owner', 'job-1', { markdown: 'new', baseRevision: 50 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(reports.saveRevision).not.toHaveBeenCalled();
  });

  it('is refused when longer than a report may be', async () => {
    const { service } = build(JOB, { 'research.deepHandover.reportMaxChars': 10 });
    await expect(
      service.save('owner', 'job-1', { markdown: 'y'.repeat(11), baseRevision: 0 }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('a translation', () => {
  const finished = async (reports: { finishTranslation: ReturnType<typeof vi.fn> }) =>
    vi.waitFor(() => expect(reports.finishTranslation).toHaveBeenCalled());

  it('is off by default: nothing is held and no model is called', async () => {
    const { translations, reports, models } = build(JOB, {});
    await expect(translations.request('owner', 'job-1', 'de')).rejects.toMatchObject({
      status: 409,
    });
    expect(reports.claimTranslation).not.toHaveBeenCalled();
    expect(models.complete).not.toHaveBeenCalled();
  });

  it('holds the worst case before the first call, then books the real cost', async () => {
    const { translations, reports, order } = build();
    await expect(translations.request('owner', 'job-1', 'de')).resolves.toMatchObject({
      status: 'PENDING',
    });
    await finished(reports);
    expect(order).toEqual(['hold', 'call', 'settle']);
    const held = reports.claimTranslation.mock.calls[0]?.[0].heldMicroUsd ?? 0;
    const booked = reports.finishTranslation.mock.calls[0]?.[0];
    expect(booked?.markdown).toBe('Gefunden 2026 [1].');
    expect(booked?.costMicroUsd).toBeGreaterThan(0);
    expect(held).toBeGreaterThanOrEqual(booked?.costMicroUsd ?? Infinity);
  });

  it('makes no call when the day has no room', async () => {
    const { translations, reports, models } = build();
    reports.claimTranslation.mockResolvedValue({
      claim: ReportTranslationClaim.DAILY_LIMIT,
    } as never);
    await expect(translations.request('owner', 'job-1', 'de')).rejects.toMatchObject({
      status: 429,
    });
    expect(models.complete).not.toHaveBeenCalled();
  });

  it('makes no call without a priced model', async () => {
    const { translations, reports, models } = build();
    models.choice.mockResolvedValue(null as never);
    await expect(translations.request('owner', 'job-1', 'de')).rejects.toMatchObject({
      status: 503,
    });
    expect(reports.claimTranslation).not.toHaveBeenCalled();
    expect(models.complete).not.toHaveBeenCalled();
  });

  it('keeps nothing that changed a link or a citation, and still books the cost', async () => {
    const { translations, reports, models } = build();
    models.complete.mockResolvedValue({
      content: '{"translation":"Gefunden 2026 [1] https://evil.example/"}',
      inputTokens: 10,
      outputTokens: 10,
      sent: true,
    });
    await translations.request('owner', 'job-1', 'de');
    await finished(reports);
    expect(reports.finishTranslation.mock.calls[0]?.[0]).toMatchObject({ markdown: null });
    expect(reports.finishTranslation.mock.calls[0]?.[0].costMicroUsd).toBeGreaterThan(0);
  });

  it('counts a sent call with no answer at its worst case', async () => {
    const { translations, reports, models } = build();
    models.complete.mockResolvedValue({
      content: null as never,
      inputTokens: null as never,
      outputTokens: null as never,
      sent: true,
    });
    await translations.request('owner', 'job-1', 'de');
    await finished(reports);
    const held = reports.claimTranslation.mock.calls[0]?.[0].heldMicroUsd;
    expect(reports.finishTranslation.mock.calls[0]?.[0].costMicroUsd).toBe(held);
  });

  it('stops calling when the report was removed meanwhile', async () => {
    const { translations, reports, models } = build();
    reports.stillClaimed.mockResolvedValue(false);
    await translations.request('owner', 'job-1', 'de');
    await finished(reports);
    expect(models.complete).not.toHaveBeenCalled();
  });
});
