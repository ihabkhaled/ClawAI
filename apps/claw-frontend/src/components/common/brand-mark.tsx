import Image from 'next/image';

import { BRAND_MARK_SRC } from '@/constants/brand.constants';
import type { BrandMarkProps } from '@/types/component.types';

/** The painted cat. Decorative: the brand name is always written beside it. */
export function BrandMark({ size, className }: BrandMarkProps): React.ReactElement {
  return (
    <Image
      src={BRAND_MARK_SRC}
      alt=""
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
      data-testid="brand-mark"
      priority
    />
  );
}
