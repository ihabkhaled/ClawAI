'use client';

import { KeyRound, LayoutTemplate, Plus } from 'lucide-react';
import { useState } from 'react';

import { ResearchTemplateDialog } from '@/components/research/research-template-dialog';
import { ResearchTemplatesDialog } from '@/components/research/research-templates-dialog';
import { ResearchVendorKeyDialog } from '@/components/research/research-vendor-key-dialog';
import { Button } from '@/components/ui/button';
import { useResearchProviderTemplates } from '@/hooks/research/use-research-provider-templates';
import { useResearchProviderAdminList } from '@/hooks/research/use-research-providers';
import { useTranslation } from '@/lib/i18n';
import { vendorKeyStates } from '@/utilities/research-provider-admin.utility';

/** The two admin buttons of the providers page: add from a template, and set a vendor key. */
export function ResearchProviderTemplateToolbar(): React.ReactElement {
  const { t } = useTranslation();
  const { templates } = useResearchProviderTemplates(true);
  const [isAddOpen, setAddOpen] = useState(false);
  const [isVendorOpen, setVendorOpen] = useState(false);
  const [isTemplatesOpen, setTemplatesOpen] = useState(false);
  const { providers } = useResearchProviderAdminList();
  // A template an admin switched off is not offered when adding a provider.
  const offered = templates.filter((template) => template.enabled !== false);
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
      <Button variant="outline" onClick={() => setTemplatesOpen(true)}>
        <LayoutTemplate className="me-2 size-4" />
        {t('researchProviderTemplates.templatesButton')}
      </Button>
      <ResearchTemplateDialog open={isAddOpen} onOpenChange={setAddOpen} templates={offered} />
      <ResearchVendorKeyDialog
        open={isVendorOpen}
        onOpenChange={setVendorOpen}
        templates={templates}
        states={vendorKeyStates(providers)}
      />
      <ResearchTemplatesDialog
        open={isTemplatesOpen}
        onOpenChange={setTemplatesOpen}
        templates={templates}
      />
    </div>
  );
}
