'use client';

import { AlertTriangle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { ErrorBoundaryFallbackProps } from '@/types/component.types';

/** The words and retry button the error boundary shows; a function so it can read the language. */
export function ErrorBoundaryFallback({ onReset }: ErrorBoundaryFallbackProps): React.ReactElement {
  const { t } = useTranslation();

  return (
    <div className="border-destructive/20 bg-destructive/5 flex min-h-[400px] flex-col items-center justify-center rounded-lg border p-8 text-center">
      <div className="bg-destructive/10 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
        <AlertTriangle className="text-destructive h-8 w-8" />
      </div>
      <h3 className="mt-4 text-lg font-semibold">{t('common.errorBoundaryTitle')}</h3>
      <p className="text-muted-foreground mt-2 max-w-sm text-sm">
        {t('common.errorBoundaryDescription')}
      </p>
      <Button variant="outline" className="mt-6" onClick={onReset}>
        {t('common.retry')}
      </Button>
    </div>
  );
}
