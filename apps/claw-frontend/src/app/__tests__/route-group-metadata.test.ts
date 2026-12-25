import { describe, expect, it } from 'vitest';

// Imported here, not inside a test: compiling the portal shell (sidebar, topbar, every hook) is not
// what these tests check, and on a busy machine it took longer than any test limit.
import { metadata as authMetadata } from '@/app/(auth)/layout';
import { metadata as portalMetadata } from '@/app/(portal)/layout';
import { metadata as notFoundMetadata } from '@/app/not-found';

describe('private route group metadata', () => {
  it('(portal)/layout.tsx exports noindex robots metadata', () => {
    expect(portalMetadata.robots).toMatchObject({ index: false, follow: false });
  });

  it('(auth)/layout.tsx exports noindex robots metadata', () => {
    expect(authMetadata.robots).toMatchObject({ index: false, follow: false });
  });

  it('not-found.tsx exports noindex robots metadata', () => {
    expect(notFoundMetadata.robots).toMatchObject({ index: false });
  });
});
