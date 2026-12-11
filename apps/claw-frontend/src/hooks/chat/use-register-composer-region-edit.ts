import { useEffect } from 'react';

import { useComposerRegionEditStore } from '@/stores/composer-region-edit.store';

/**
 * Makes this composer's mask editor the one "Edit a region" opens, for as long
 * as it is mounted. Unregisters only itself.
 */
export function useRegisterComposerRegionEdit(open: (fileId: string) => void): void {
  const register = useComposerRegionEditStore((state) => state.register);
  const unregister = useComposerRegionEditStore((state) => state.unregister);

  useEffect(() => {
    register(open);
    return () => {
      unregister(open);
    };
  }, [open, register, unregister]);
}
