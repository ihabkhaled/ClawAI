'use client';

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { TableHead } from '@/components/ui/table';
import { FeedbackSortDirection } from '@/enums';
import type { AdminFeedbackSortHeaderProps } from '@/types/feedback-props.types';

export function AdminFeedbackSortHeader({ field, label, sort }: AdminFeedbackSortHeaderProps) {
  const isActive = sort.sortBy === field;
  const isAscending = sort.sortDir === FeedbackSortDirection.ASC;
  const ActiveIcon = isAscending ? ArrowUp : ArrowDown;
  const Icon = isActive ? ActiveIcon : ArrowUpDown;
  const activeOrder = isAscending ? 'ascending' : 'descending';

  return (
    <TableHead aria-sort={isActive ? activeOrder : 'none'}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-ms-3 gap-1"
        onClick={() => sort.toggle(field)}
      >
        {label}
        <Icon className="h-3 w-3" aria-hidden="true" />
      </Button>
    </TableHead>
  );
}
