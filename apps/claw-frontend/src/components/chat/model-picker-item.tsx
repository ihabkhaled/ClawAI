import { Check } from 'lucide-react';

import { ModelCapabilityBadges } from '@/components/chat/model-capability-badges';
import { ModelCostMark } from '@/components/chat/model-cost-mark';
import type { ModelPickerItemProps } from '@/types';
import { cn } from '@/utilities';

export function ModelPickerItem({
  id,
  option,
  isSelected,
  isActive,
  onSelect,
  onHover,
}: ModelPickerItemProps): React.ReactElement {
  // Not on the user's plan: visible so they can see what an upgrade adds, but dimmed and inert.
  const isLocked = option.isLocked === true;
  // Credit would pay for it: dimmed as a hint, still selectable (only isLocked blocks).
  const isDimmed = !isLocked && option.outsideAllowance === true;
  return (
    // A listbox option, not a cmdk item: the list is virtualised, so only the
    // rows near the viewport are mounted and the picker owns the highlight.
    <div
      id={id}
      role="option"
      aria-selected={isSelected}
      aria-disabled={isLocked || undefined}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (!isLocked && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          onSelect(option.value);
        }
      }}
      data-active={isActive}
      onClick={() => {
        if (!isLocked) {
          onSelect(option.value);
        }
      }}
      onMouseMove={() => {
        if (!isActive) {
          onHover(option.value);
        }
      }}
      className={cn(
        'touch:min-h-11 touch:text-base relative flex cursor-default items-center gap-2 overflow-hidden rounded-sm px-2 py-1.5 text-sm whitespace-nowrap outline-none select-none',
        isActive && 'bg-accent text-accent-foreground',
        isLocked && 'cursor-not-allowed opacity-50',
        isDimmed && 'opacity-60',
      )}
    >
      <Check className={cn('h-3.5 w-3.5 shrink-0', isSelected ? 'opacity-100' : 'opacity-0')} />
      {/* ADR-234. On a phone the size sits UNDER the name, where a 44px row has the room, so the
          name and the whole size are both readable. From `sm` up they share one line: the name keeps
          its natural width and the size (flex-1, basis 0) takes what is left and clips with an
          ellipsis (the tooltip has the rest), so "GPT Oss 120b" never loses its "120b" for it. */}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2">
        <span className={cn('truncate-fixed', option.scale !== undefined && 'sm:min-w-[4rem]')}>
          {option.label}
        </span>
        {option.scale !== undefined ? (
          <span
            title={option.scale.title}
            data-testid="model-scale"
            dir="auto"
            className="text-muted-foreground truncate-fixed touch:text-xs min-w-0 text-[11px] leading-none sm:flex-1 sm:text-end"
          >
            {option.scale.label}
          </span>
        ) : null}
      </span>
      {isLocked ? (
        <span className="border-border bg-muted text-muted-foreground shrink-0 rounded border px-1.5 py-0.5 text-[10px] leading-none whitespace-nowrap">
          {option.lockedLabel}
        </span>
      ) : null}
      {option.costClass !== undefined ? (
        <ModelCostMark costClass={option.costClass} outsideAllowance={option.outsideAllowance} />
      ) : null}
      {/* Rows are a fixed height, so on a narrow screen, and on a locked row, the lock label, the cost
          mark and the size win the width. */}
      {!isLocked && option.capabilities !== undefined ? (
        <span className="hidden shrink-0 sm:flex">
          <ModelCapabilityBadges capabilities={option.capabilities} />
        </span>
      ) : null}
      {!isLocked && option.specifications !== undefined && option.specifications.length > 0 ? (
        <span className="hidden shrink-0 flex-wrap justify-end gap-1 sm:flex">
          {option.specifications.map((specification) => (
            <span
              key={specification}
              className="border-border bg-muted text-muted-foreground touch:text-xs rounded border px-1.5 py-0.5 text-[10px] leading-none"
            >
              {specification}
            </span>
          ))}
        </span>
      ) : null}
    </div>
  );
}
