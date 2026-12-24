import { vi } from 'vitest';

import { WORKSPACE_SEARCH_QUERY_MAX_CHARS } from '../../../../common/constants';
import { httpRequest } from '../../../../common/utilities';
import { ContextAssemblyManager } from '../context-assembly.manager';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ WORKSPACE_SERVICE_URL: 'http://workspace-service:4014' }) },
}));
vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildInterServiceAuthHeader: () => 'Bearer test',
  httpRequest: vi.fn(),
}));

const search = async (query: string): Promise<string | undefined> => {
  vi.mocked(httpRequest).mockClear();
  vi.mocked(httpRequest).mockResolvedValue({ status: 200, ok: true, data: { results: [] } });
  const fetchWorkspaceContext = Reflect.get(
    ContextAssemblyManager.prototype,
    'fetchWorkspaceContext',
  ) as (userId: string, query: string) => Promise<unknown>;
  await fetchWorkspaceContext.call({ logger: { debug: vi.fn(), warn: vi.fn() } }, 'user-1', query);
  const request = vi.mocked(httpRequest).mock.calls[0]?.[0];
  return (request?.body as { query: string } | undefined)?.query;
};

describe('the workspace search query', () => {
  it('is sent whole when workspace-service accepts its length', async () => {
    await expect(search('quarterly plan')).resolves.toBe('quarterly plan');
  });

  it('is cut to the length workspace-service accepts, so a long turn is not refused', async () => {
    const long = 'a'.repeat(WORKSPACE_SEARCH_QUERY_MAX_CHARS + 2_000);

    await expect(search(long)).resolves.toHaveLength(WORKSPACE_SEARCH_QUERY_MAX_CHARS);
  });

  it('never sends half of a character', async () => {
    const long = `${'a'.repeat(WORKSPACE_SEARCH_QUERY_MAX_CHARS - 1)}\u{1F600}tail`;

    const sent = await search(long);

    expect(sent?.length).toBeLessThanOrEqual(WORKSPACE_SEARCH_QUERY_MAX_CHARS);
    expect(sent).not.toMatch(/[\uD800-\uDFFF]/u);
  });

  it('drops the half character at the cut, so the rest can still match', async () => {
    const head = 'a'.repeat(WORKSPACE_SEARCH_QUERY_MAX_CHARS - 1);

    await expect(search(`${head}\u{1F600}tail`)).resolves.toBe(head);
  });

  it('cuts Arabic text by the same count workspace-service uses', async () => {
    const long = 'ب'.repeat(WORKSPACE_SEARCH_QUERY_MAX_CHARS + 1);

    await expect(search(long)).resolves.toBe('ب'.repeat(WORKSPACE_SEARCH_QUERY_MAX_CHARS));
  });

  it('skips leading blank space, so a long turn is not searched as blanks', async () => {
    const long = `${' \n'.repeat(WORKSPACE_SEARCH_QUERY_MAX_CHARS)}quarterly plan`;

    await expect(search(long)).resolves.toBe('quarterly plan');
  });

  it('does not search a turn that is only blank space', async () => {
    await search('      \n\n   ');

    expect(httpRequest).not.toHaveBeenCalled();
  });
});
