import { type Mock, vi } from 'vitest';
import { WorkspaceActionType } from '../../../../common/enums/workspace-action-type.enum';
import { GitLabWriteActionsHelper } from '../gitlab-write-actions.helper';

global.fetch = vi.fn();

const comment = { projectId: '42', iid: '7', body: 'Looks good' };
const NOTES_URL = 'https://gitlab.com/api/v4/projects/42/merge_requests/7/notes';

describe('GitLabWriteActionsHelper — payload baseUrl', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'note-1', web_url: 'https://gitlab.com/x/y/-/merge_requests/7' }),
    });
  });

  it.each([
    'https://gitlab.com',
    'https://gitlab.com/',
    'https://gitlab.com///',
    'https://gitlab.com/api/v4',
    'https://gitlab.com/api/v4//',
  ])('trims %j to the gitlab.com API as before', async (baseUrl) => {
    const helper = new GitLabWriteActionsHelper();
    const result = await helper.execute('token', WorkspaceActionType.CREATE_MR_COMMENT, {
      ...comment,
      baseUrl,
    });
    expect(result.success).toBe(true);
    expect((global.fetch as Mock).mock.calls[0]?.[0]).toBe(NOTES_URL);
  });

  // The payload is user or model text up to the 10 MB body limit. The former trailing-slash
  // pattern took 13 seconds on 200,000 slashes before a letter (measured 2026-11-29).
  it('refuses a 200,000-character baseUrl of slashes in under 500 ms, before any request', async () => {
    const helper = new GitLabWriteActionsHelper();
    const started = performance.now();
    const result = await helper.execute('token', WorkspaceActionType.CREATE_MR_COMMENT, {
      ...comment,
      baseUrl: `${'/'.repeat(199_999)}x`,
    });
    expect(performance.now() - started).toBeLessThan(500);
    expect(result.success).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('trims 200,000 trailing slashes after a real host in under 500 ms', async () => {
    const helper = new GitLabWriteActionsHelper();
    const started = performance.now();
    const result = await helper.execute('token', WorkspaceActionType.CREATE_MR_COMMENT, {
      ...comment,
      baseUrl: `https://gitlab.com${'/'.repeat(200_000)}`,
    });
    expect(performance.now() - started).toBeLessThan(500);
    expect(result.success).toBe(true);
    expect((global.fetch as Mock).mock.calls[0]?.[0]).toBe(NOTES_URL);
  });
});
