'use client';

import { KeyRound, Plus } from 'lucide-react';
import { useState } from 'react';

import { ResearchTemplateDialog } from '@/components/research/research-template-dialog';
import { ResearchVendorKeyDialog } from '@/components/research/research-vendor-key-dialog';
import { Button } from '@/components/ui/button';
import { useResearchProviderTemplates } from '@/hooks/research/use-research-provider-templates';
import { useTranslation } from '@/lib/i18n';

/** The two admin buttons of the providers page: add from a template, and set a vendor key. */
export function ResearchProviderTemplateToolbar(): React.ReactElement {
  const { t } = useTranslation();
  const { templates } = useResearchProviderTemplates(true);
  const [isAddOpen, setAddOpen] = useState(false);
  const [isVendorOpen, setVendorOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button onClick={() => setAddOpen(true)}>
        <Plus className="me-2 size-4" />
        {t('researchProviderTemplates.addFromTemplate')}
      </Button>
      <Button variant="outline" onClick={() => setVendorOpen(true)}>
        <KeyRound className="me-2 size-4" />
        {t('researchProviderTemplates.vendorKey')}
      </Button>
      <ResearchTemplateDialog open={isAddOpen} onOpenChange={setAddOpen} templates={templates} />
      <ResearchVendorKeyDialog
        open={isVendorOpen}
        onOpenChange={setVendorOpen}
        templates={templates}
      />
    </div>
  );
}
