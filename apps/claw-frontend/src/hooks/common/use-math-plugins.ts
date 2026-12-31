import { useEffect, useState } from 'react';

import type { MathPlugins } from '@/types/markdown-math.types';

/** The maths plugins once loaded; `null` until then, and for text without maths. */
export function useMathPlugins(hasMath: boolean): MathPlugins | null {
  const [plugins, setPlugins] = useState<MathPlugins | null>(null);

  useEffect(() => {
    if (!hasMath || plugins !== null) {
      return undefined;
    }
    let active = true;
    void import('@/lib/markdown/math-plugins').then((module) => {
      if (active) {
        setPlugins(module.mathPlugins);
      }
    });
    return () => {
      active = false;
    };
  }, [hasMath, plugins]);

  return hasMath ? plugins : null;
}
