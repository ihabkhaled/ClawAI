import type { ReactElement } from 'react';

import type { WatchdogDetailSectionProps } from '@/types/watchdog-attack.types';

/**
 * One titled block of an expanded alert. Values may be attacker-typed: they are text nodes that wrap
 * anywhere, so a long one cannot widen a phone screen.
 */
export function WatchdogDetailSection({
  title,
  fields,
  children,
}: WatchdogDetailSectionProps): ReactElement {
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      {fields === undefined ? null : (
        <dl className="grid grid-cols-1 gap-1">
          {fields.map(({ label, value }) => (
            <div key={label} className="flex min-w-0 flex-wrap gap-x-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd dir="auto" className="max-w-full min-w-0 break-all whitespace-pre-wrap">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}
