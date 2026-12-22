'use client';

import { Zap } from 'lucide-react';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { LOGIN_FEATURE_HIGHLIGHTS } from '@/constants/login.constants';
import { CopyrightNoticeVariant } from '@/enums/copyright-notice-variant.enum';
import { useTranslation } from '@/lib/i18n';

export function LoginBrandingPanel(): React.ReactElement {
  const { t } = useTranslation();

  return (
    <div className="from-primary/15 via-primary/5 to-background hidden h-full w-full flex-col justify-between bg-gradient-to-br p-10 lg:flex">
      <div className="flex items-center gap-3">
        <div className="bg-primary flex h-11 w-11 items-center justify-center rounded-xl shadow-sm">
          <Zap className="text-primary-foreground h-6 w-6" aria-hidden="true" />
        </div>
        <div className="flex flex-col leading-tight">
          <span className="text-lg font-semibold tracking-tight">{t('auth.welcomeTitle')}</span>
          <span className="text-muted-foreground text-xs">{t('auth.welcomeSubtitle')}</span>
          <CopyrightNotice variant={CopyrightNoticeVariant.COMPACT} />
        </div>
      </div>

      <div className="space-y-6">
        <div className="space-y-2">
          <h2 className="text-2xl font-bold tracking-tight">{t('auth.brandingHeadline')}</h2>
          <p className="text-muted-foreground max-w-md text-sm">{t('auth.brandingSubheadline')}</p>
        </div>

        <ul className="space-y-4" aria-label={t('auth.featuresAriaLabel')}>
          {LOGIN_FEATURE_HIGHLIGHTS.map((feature) => {
            const Icon = feature.icon;
            return (
              <li key={feature.titleKey} className="flex items-start gap-3">
                <div className="bg-primary/10 text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm leading-snug font-medium">{t(feature.titleKey)}</p>
                  <p className="text-muted-foreground text-xs">{t(feature.descriptionKey)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="text-muted-foreground text-xs">{t('auth.tagline')}</p>
    </div>
  );
}
