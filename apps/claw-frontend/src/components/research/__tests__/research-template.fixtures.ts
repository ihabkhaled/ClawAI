import type { ResearchProviderTemplate } from '@/types/research-provider-template.types';

export const FAKE_KEY = 'fake-credential-1';

export const TEMPLATES: ResearchProviderTemplate[] = [
  {
    id: 't1',
    slug: 'serpent-web',
    vendor: 'serpent',
    label: 'Web search',
    description: 'Plain web results',
    kind: 'GENERIC_HTTP',
    baseUrl: 'https://vendor.example',
    engines: [
      {
        id: 'google',
        label: 'Google',
        overlay: { mapping: { request: { fixed: { engine: 'google' } } } },
      },
      {
        id: 'bing',
        label: 'Bing',
        overlay: { mapping: { request: { fixed: { engine: 'bing' } } } },
      },
    ],
    enabled: true,
    needsKey: true,
    blank: false,
    isSystem: true,
    timeoutMs: 15_000,
    defaultPriority: 100,
    costMicroUsdPerCall: 50,
  },
  {
    id: 't2',
    slug: 'free-feed',
    vendor: 'freefeed',
    label: 'Free feed',
    description: null,
    kind: 'GENERIC_HTTP',
    baseUrl: 'https://free.example',
    engines: [],
    needsKey: false,
    blank: false,
    isSystem: true,
    timeoutMs: 10_000,
    defaultPriority: 200,
    costMicroUsdPerCall: null,
  },
];
