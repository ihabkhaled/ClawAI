import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { DeepResearchHubLinkInput } from '@/types/deep-research-hub.types';
import { hubLinksOf } from '@/utilities/deep-research-hub.utility';

/** The places that decide how Deep research behaves, each with its current state and a link. */
export function DeepResearchAdminLinks(input: DeepResearchHubLinkInput): React.ReactElement {
  const { t } = input;
  return (
    <Card data-testid="deep-hub-links">
      <CardHeader>
        <CardTitle>{t('deepResearchHub.links.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {hubLinksOf(input).map((link) => (
            <li
              key={link.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
              data-testid={`deep-hub-link-${link.id}`}
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">{link.title}</p>
                <p className="text-muted-foreground text-xs" dir="auto">
                  {link.value ?? t('common.loading')}
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link
                  href={link.href}
                  aria-label={`${t('deepResearchHub.links.open')}: ${link.title}`}
                >
                  {t('deepResearchHub.links.open')}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
