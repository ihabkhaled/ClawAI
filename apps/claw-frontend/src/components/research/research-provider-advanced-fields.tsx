'use client';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { ResearchProviderEditFieldsProps } from '@/types/research-provider-edit.types';

/**
 * The engine (a select, only when the row's template offers engines) and the reply mapping (folded under Advanced).
 * The server checks the mapping before it is saved and answers with a fixed sentence the dialog shows.
 */
export function ResearchProviderAdvancedFields({
  form,
  onSetField,
  t,
  disabled,
  engines = [],
}: ResearchProviderEditFieldsProps): React.ReactElement {
  return (
    <>
      {engines.length > 0 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="rpe-engine" className="text-sm font-medium">
            {t('researchProviderTemplates.engine')}
          </label>
          <Select
            value={form.engineId}
            onValueChange={(value) => onSetField('engineId', value)}
            disabled={disabled}
          >
            <SelectTrigger id="rpe-engine">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {engines.map((engine) => (
                <SelectItem key={engine.id} value={engine.id}>
                  {engine.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <details className="rounded border p-3">
        <summary className="cursor-pointer text-sm font-medium">
          {t('researchProviderTemplates.advanced')}
        </summary>
        <div className="mt-3 flex flex-col gap-1">
          <label htmlFor="rpe-mapping" className="text-sm font-medium">
            {t('researchProviderTemplates.mapping')}
          </label>
          <Textarea
            id="rpe-mapping"
            dir="ltr"
            rows={8}
            value={form.mappingJson}
            disabled={disabled}
            onChange={(event) => onSetField('mappingJson', event.target.value)}
          />
          <p className="text-muted-foreground text-xs">
            {t('researchProviderTemplates.mappingEditHint')}
          </p>
        </div>
      </details>
    </>
  );
}
