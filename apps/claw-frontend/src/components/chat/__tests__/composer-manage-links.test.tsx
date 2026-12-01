import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ComposerContextPackPicker } from '@/components/chat/composer-context-pack-picker';
import { ComposerMemoryView } from '@/components/chat/composer-memory-view';
import { ContextSaveCard } from '@/components/chat/context-save-card';
import { ContextSaveStatus, MemoryType, Permission, UserRole } from '@/enums';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';
import type {
  ComposerContextDialogProps,
  ComposerContextPackListProps,
} from '@/types/composer-context.types';

/** Chat is open to everyone; its links to Memory and Context must follow those pages' permissions. */
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/chat/use-context-save-card', () => ({
  useContextSaveCard: () => ({ isPending: false }),
}));
vi.mock('@/repositories/auth/auth.repository', () => ({
  authRepository: { entitlements: () => Promise.resolve({ plan: { featureGates: {} } }) },
}));

const wrapper = ({ children }: { children: ReactNode }): ReactElement => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

function signInWith(permissions: Permission[]): void {
  useAuthStore.getState().setAuth({
    accessToken: 'a',
    refreshToken: 'r',
    user: { id: 'u1', role: UserRole.USER, permissions } as unknown as UserProfile,
    persistent: true,
  });
}

const picker = {
  picker: { packs: [], selectedIds: [], selectedCount: 0, atLimit: false, isLoading: false },
} as unknown as ComposerContextPackListProps;
const memory = {
  open: true,
  onClose: vi.fn(),
  preview: { bundle: null, useMemory: false, isLoading: false, isError: false },
} as unknown as ComposerContextDialogProps;
const saved = {
  status: ContextSaveStatus.SAVED,
  memory: { id: 'm1', type: MemoryType.FACT, preview: 'p', link: '/memory?memoryId=m1' },
  pack: { id: 'p1', name: 'Trips', created: true, link: '/context?packId=p1' },
};

describe('links from chat to Memory and Context', () => {
  afterEach(() => useAuthStore.getState().clearAuth());

  it('are not offered to an account that may not open those pages', () => {
    signInWith([Permission.CHAT_USE]);
    render(
      <>
        <ComposerContextPackPicker {...picker} />
        <ContextSaveCard messageId="a1" threadId="t1" record={saved} />
        <ComposerMemoryView {...memory} />
      </>,
      { wrapper },
    );

    expect(screen.queryByRole('link', { hidden: true })).toBeNull();
    // What was saved is still reported; only the dead link goes.
    expect(screen.getByText('chat.contextSave.savedMemory')).toBeInTheDocument();
    expect(screen.getByText('Trips')).toBeInTheDocument();
  });

  it('are offered to an account that holds the permissions', () => {
    signInWith([Permission.MEMORY_USE, Permission.CONTEXT_PACK_READ_OWN]);
    render(
      <>
        <ComposerContextPackPicker {...picker} />
        <ContextSaveCard messageId="a1" threadId="t1" record={saved} />
        <ComposerMemoryView {...memory} />
      </>,
      { wrapper },
    );

    expect(
      screen.getAllByRole('link', { hidden: true }).map((link) => link.getAttribute('href')),
    ).toEqual(['/context', '/memory?memoryId=m1', '/context?packId=p1', '/memory']);
  });
});
