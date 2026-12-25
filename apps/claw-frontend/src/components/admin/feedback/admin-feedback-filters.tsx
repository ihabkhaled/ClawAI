'use client';

import { FeedbackStatus } from '@claw/shared-types';

import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  FEEDBACK_SOURCE_OPTIONS,
  FEEDBACK_STATUS_TABS,
  FEEDBACK_TYPE_OPTIONS,
} from '@/constants/feedback.constants';
import { useTranslation } from '@/lib/i18n';
import type { AdminFeedbackFiltersProps } from '@/types/feedback-props.types';

export function AdminFeedbackFilters({
  status,
  onStatusChange,
  type,
  onTypeChange,
  source,
  onSourceChange,
  search,
  onSearchChange,
  counts,
}: AdminFeedbackFiltersProps) {
  const { t } = useTranslation();

  // "All" is every status except archived, counted from the stats so it does
  // not change with the tab, search or page on screen.
  const openCount = Object.entries(counts)
    .filter(([key]) => key !== FeedbackStatus.ARCHIVED)
    .reduce((sum, [, count]) => sum + count, 0);

  const statusTabs = FEEDBACK_STATUS_TABS.map((tab) => ({
    value: tab.value,
    label: t(tab.labelKey),
    count: tab.value === 'all' ? openCount : (counts[tab.value] ?? 0),
  }));

  return (
    <div className="space-y-4">
      <Tabs value={status} onValueChange={onStatusChange}>
        <TabsList className="h-auto max-w-full flex-wrap justify-start">
          {statusTabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label} ({tab.count})
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
        <Select value={type} onValueChange={onTypeChange}>
          <SelectTrigger className="w-full sm:w-[200px]">
            <SelectValue placeholder={t('feedback.admin.type.placeholder')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('feedback.admin.type.all')}</SelectItem>
            {FEEDBACK_TYPE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {t(opt.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={source} onValueChange={onSourceChange}>
          <SelectTrigger
            className="w-full sm:w-[200px]"
            aria-label={t('feedback.admin.source.label')}
            data-testid="feedback-source-filter"
          >
            <SelectValue placeholder={t('feedback.admin.source.label')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('feedback.admin.source.all')}</SelectItem>
            {FEEDBACK_SOURCE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {t(opt.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Input
          placeholder={t('feedback.admin.searchPlaceholder')}
          aria-label={t('feedback.admin.searchLabel')}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full sm:max-w-sm sm:flex-1"
        />
      </div>
    </div>
  );
}
