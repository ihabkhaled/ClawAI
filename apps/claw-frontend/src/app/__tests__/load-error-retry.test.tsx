// A list that failed to load offered nothing but a reload: each of these pages now has a Retry button.
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ContextPage from '@/app/(portal)/context/page';
import FilesPage from '@/app/(portal)/files/page';
import MemoryPage from '@/app/(portal)/memory/page';
import WorkspacePage from '@/app/(portal)/workspace/page';

const retry = vi.fn();
const failed = (): object => ({
  t: (key: string) => key,
  isError: true,
  error: new Error('down'),
  retry,
});

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/memory/use-memory-page', () => ({ useMemoryPage: () => failed() }));
vi.mock('@/hooks/context-packs/use-context-page', () => ({ useContextPage: () => failed() }));
vi.mock('@/hooks/files/use-files-page', () => ({ useFilesPage: () => failed() }));
vi.mock('@/hooks/workspace/use-workspace-page', () => ({ useWorkspacePage: () => failed() }));

describe.each([
  ['memory', MemoryPage],
  ['context packs', ContextPage],
  ['files', FilesPage],
  ['workspace', WorkspacePage],
])('the %s page when its list cannot be read', (_name, Page) => {
  beforeEach(() => retry.mockClear());

  it('asks again from a Retry button', () => {
    render(<Page />);

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));

    expect(retry).toHaveBeenCalledOnce();
  });
});
