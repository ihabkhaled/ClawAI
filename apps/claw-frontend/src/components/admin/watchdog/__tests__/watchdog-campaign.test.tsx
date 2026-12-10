import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { WatchdogAddressLink } from '@/components/admin/watchdog/watchdog-address-link';
import { WatchdogCampaignPaths } from '@/components/admin/watchdog/watchdog-campaign-paths';
import { WatchdogCampaignSummary } from '@/components/admin/watchdog/watchdog-campaign-summary';
import { WatchdogCampaignViewSwitch } from '@/components/admin/watchdog/watchdog-campaign-view-switch';
import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogNoiseView } from '@/enums/watchdog-noise-view.enum';
import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import {
  normaliseWatchdogAlert,
  normaliseWatchdogAlertDetail,
} from '@/utilities/watchdog-alert-normalise.utility';
import { getWatchdogCampaignSpan, toWatchdogCampaign } from '@/utilities/watchdog-campaign.utility';

const t: TranslateFunction = (key, params) =>
  params ? `${key}|${Object.values(params).join('|')}` : key;

const campaign = {
  family: 'vite-fs',
  requests: 4,
  paths: ['/@fs/etc/passwd', '/<img src=x onerror=alert(1)>'],
  sources: ['192.0.2.10'],
  sourceCount: 1,
  startedAt: '2026-12-05T08:00:00.000Z',
  lastAt: '2026-12-05T08:00:08.000Z',
  noise: true,
};

const alert: WatchdogAlert = {
  id: 'a1',
  domain: WatchdogDomain.NGINX,
  severity: WatchdogSeverity.LOW,
  explanation: 'Scan.',
  createdAt: '2026-12-05T08:00:00.000Z',
  campaign,
  probeFamily: { id: 'vite-fs', name: 'Vite file read', cves: ['CVE-2025-30208'] },
};

describe('campaign display', () => {
  it('shows requests, span, path and source counts, family and CVE ids', () => {
    render(<WatchdogCampaignSummary alert={alert} t={t} />);
    const line = screen.getByTestId('watchdog-campaign-summary');
    for (const text of [
      'campaign.requests|4',
      'campaign.spanSeconds|8',
      'campaign.paths|2',
      'campaign.sources|1',
      'campaign.family|Vite file read',
      'CVE-2025-30208',
    ]) {
      expect(line).toHaveTextContent(text);
    }
  });

  it('shows the family and CVE ids of an alert that is not a campaign', () => {
    render(<WatchdogCampaignSummary alert={{ ...alert, campaign: undefined }} t={t} />);
    const line = screen.getByTestId('watchdog-campaign-summary');
    expect(line).toHaveTextContent('CVE-2025-30208');
    expect(line).not.toHaveTextContent('campaign.requests');
  });

  it('falls back to the family word and shows nothing without either', () => {
    const { container, rerender } = render(
      <WatchdogCampaignSummary alert={{ ...alert, probeFamily: undefined }} t={t} />,
    );
    expect(container).toHaveTextContent('campaign.family|vite-fs');
    rerender(
      <WatchdogCampaignSummary
        alert={{ ...alert, campaign: undefined, probeFamily: undefined }}
        t={t}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the paths as plain text, never as markup', () => {
    const { container } = render(<WatchdogCampaignPaths alert={alert} t={t} />);
    expect(screen.getByText('/<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('picks the unit of the time span and rejects unreadable times', () => {
    const start = '2026-12-05T08:00:00.000Z';
    expect(getWatchdogCampaignSpan(start, '2026-12-05T08:10:00.000Z')?.count).toBe(10);
    expect(getWatchdogCampaignSpan(start, '2026-12-05T11:00:00.000Z')?.count).toBe(3);
    expect(getWatchdogCampaignSpan(start, 'nonsense')).toBeNull();
    // A single request lasts no time: say nothing rather than "Over 0 seconds".
    expect(getWatchdogCampaignSpan(start, start)).toBeNull();
  });

  it('normalises the wire shape and bounds the lists', () => {
    expect(toWatchdogCampaign(null)).toBeUndefined();
    expect(toWatchdogCampaign({ family: 'x' })).toBeUndefined();
    const paths = Array.from({ length: 50 }, (_, index) => `/p${index}`);
    expect(toWatchdogCampaign({ requests: 1, paths })?.paths).toHaveLength(20);
    expect(normaliseWatchdogAlert({ ...alert, campaign: undefined }).campaign).toBeUndefined();
    const detail = normaliseWatchdogAlertDetail({
      alert: { ...alert, probeFamily: undefined },
      evidence: { probeFamily: alert.probeFamily },
    });
    expect(detail.alert.probeFamily).toEqual(alert.probeFamily);
  });

  it('switches to the refused-at-edge view', async () => {
    const setNoise = vi.fn();
    render(
      <WatchdogCampaignViewSwitch view={{ noise: WatchdogNoiseView.EXCLUDE, setNoise }} t={t} />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'adminWatchdog.address.views.refusedAtEdge' }),
    );
    expect(setNoise).toHaveBeenCalledWith(WatchdogNoiseView.ONLY);
  });
});

describe('address link', () => {
  it.each([
    ['192.0.2.10', '/admin/security/watchdog/addresses/192.0.2.10'],
    ['2001:db8::1', '/admin/security/watchdog/addresses/2001%3Adb8%3A%3A1'],
  ])('links %s to its profile', (address, href) => {
    render(<WatchdogAddressLink address={address} />);
    expect(screen.getByRole('link', { name: address })).toHaveAttribute('href', href);
  });

  it.each(['auth-service', '../../etc/passwd', 'javascript:alert(1)'])(
    'does not link %s',
    (source) => {
      render(<WatchdogAddressLink address={source} fallback={source} />);
      expect(screen.queryByRole('link')).toBeNull();
      expect(screen.getByText(source)).toBeInTheDocument();
    },
  );
});
