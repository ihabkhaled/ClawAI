'use client';

import { CheckCircle2, CircleAlert, KeyRound } from 'lucide-react';
import { useState } from 'react';

import { ResearchVendorKeyDialog } from '@/components/research/research-vendor-key-dialog';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RESEARCH_ALL_VENDORS_VALUE } from '@/constants/research-provider-template.constants';
import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderVendorBarProps } from '@/types/research-provider-template.types';
import {
  NO_VENDOR_FILTER,
  researchVendorName,
  vendorKeyStates,
} from '@/utilities/research-provider-admin.utility';

/** The vendor filter and, per vendor, whether a key is stored and a button to set it. 35 rows are read by vendor. */
export function ResearchProviderVendorBar({
  providers,
  templates,
  vendor,
  onVendorChange,
  canWrite,
}: ResearchProviderVendorBarProps): React.ReactElement | null {
  const { t } = useTranslation();
  const [keyFor, setKeyFor] = useState<string | null>(null);
  const states = vendorKeyStates(providers);
  if (states.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="rp-vendor-filter" className="text-sm font-medium">
          {t('researchProviderTemplates.vendorFilter')}
        </label>
        <Select
          value={vendor === '' ? RESEARCH_ALL_VENDORS_VALUE : vendor}
          onValueChange={(value) =>
            onVendorChange(value === RESEARCH_ALL_VENDORS_VALUE ? '' : value)
          }
        >
          <SelectTrigger id="rp-vendor-filter" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={RESEARCH_ALL_VENDORS_VALUE}>
              {t('researchProviderTemplates.vendorAll')}
            </SelectItem>
            {states.map((state) => (
              <SelectItem key={state.vendor} value={state.vendor}>
                {researchVendorName(state.vendor, t)}
              </SelectItem>
            ))}
            <SelectItem value={NO_VENDOR_FILTER}>
              {t('researchProviderTemplates.vendorNone')}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <ul
        aria-label={t('researchProviderTemplates.vendorsHeading')}
        className="flex flex-wrap items-center gap-2"
      >
        {states.map((state) => {
          const stored = state.stored > 0;
          return (
            <li
              key={state.vendor}
              className="flex items-center gap-2 rounded border px-2 py-1 text-xs"
            >
              {stored ? (
                <CheckCircle2 className="size-4 text-green-600" aria-hidden="true" />
              ) : (
                <CircleAlert className="text-destructive size-4" aria-hidden="true" />
              )}
              <span>
                {t('researchProviderTemplates.vendorKeyState', {
                  ...state,
                  vendor: researchVendorName(state.vendor, t),
                })}
              </span>
              {canWrite ? (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t('researchProviderTemplates.vendorSetKey', {
                    vendor: researchVendorName(state.vendor, t),
                  })}
                  onClick={() => setKeyFor(state.vendor)}
                >
                  <KeyRound className="me-1 size-4" />
                  {t('researchProviderTemplates.vendorKey')}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {keyFor !== null ? (
        <ResearchVendorKeyDialog
          open
          onOpenChange={(next) => (next ? undefined : setKeyFor(null))}
          templates={templates}
          initialVendor={keyFor}
          states={states}
        />
      ) : null}
    </div>
  );
}
