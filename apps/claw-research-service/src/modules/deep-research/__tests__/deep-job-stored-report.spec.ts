import { describe, expect, it } from 'vitest';

import { DeepJobReportStatus } from '../enums/deep-job-report-status.enum';
import { storedReportOf } from '../utilities/deep-job-stored-report.utility';

describe('a report stored on a job before reports were written by chat-service', () => {
  it('reads a report a dead process left half written as unavailable', () => {
    const now = new Date();
    const writing = { status: DeepJobReportStatus.WRITING };

    expect(storedReportOf(writing, new Date(now.getTime() - 60_000), now)).toEqual(writing);
    expect(storedReportOf(writing, new Date(now.getTime() - 600_000), now)).toEqual({
      status: DeepJobReportStatus.UNAVAILABLE,
    });
    expect(storedReportOf(null, now, now)).toBeNull();
  });

  it('keeps a finished legacy report as it was stored', () => {
    const now = new Date();
    const ready = {
      status: DeepJobReportStatus.READY,
      model: 'm',
      generatedAt: 'then',
      sections: [{ heading: 'H', paragraphs: [{ text: 'T', sources: [1] }] }],
      sources: [{ index: 1, title: 'S', url: 'https://a.example/' }],
    };

    expect(storedReportOf(ready, now, now)).toEqual(ready);
  });
});
