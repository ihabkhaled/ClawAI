// Made-up jobs for the fake API: 60 rows so every page size and the pager have something to show.
export type FakeJob = {
  id: string;
  title: string;
  topic: string;
  status: string;
  origin: 'PAGE' | 'CHAT';
  billing: 'INCLUDED' | 'PAID' | 'EXEMPT';
  stage: string | null;
  language: string;
  languages: string[];
  hasReport: boolean;
  activeSeconds: number;
  createdAt: string;
  pagesRead: number;
  sourcesFound: number;
  queriesRun: number;
};

const STATUSES = ['COMPLETED', 'RUNNING', 'QUEUED', 'FAILED', 'CANCELLED', 'COMPLETED_PARTIAL', 'WRITING'];
const TOPICS = [
  'Solar panel recycling',
  'Lithium supply in 2027',
  'Heat pumps in cold climates',
  'Arabic news coverage of grid storage',
  'Wind turbine blade disposal',
  'Hydrogen trains in Europe',
];

export function seedJobs(): FakeJob[] {
  return Array.from({ length: 60 }, (_, index) => {
    const status = STATUSES[index % STATUSES.length] ?? 'COMPLETED';
    const day = String(1 + (index % 28)).padStart(2, '0');
    return {
      id: `job-${index + 1}`,
      title: `${TOPICS[index % TOPICS.length] ?? 'Topic'} ${index + 1}`,
      topic: TOPICS[index % TOPICS.length] ?? 'Topic',
      status,
      origin: index % 3 === 0 ? 'CHAT' : 'PAGE',
      billing: index % 5 === 0 ? 'PAID' : 'INCLUDED',
      stage: status === 'RUNNING' ? 'READING' : null,
      language: index % 4 === 0 ? 'ar' : 'en',
      languages: index % 4 === 0 ? ['ar', 'en'] : ['en'],
      hasReport: status === 'COMPLETED' || status === 'COMPLETED_PARTIAL',
      activeSeconds: 60 + index * 7,
      createdAt: `2026-12-${day}T10:00:00.000Z`,
      pagesRead: 8 + (index % 30),
      sourcesFound: 40 + (index % 30),
      queriesRun: 3 + (index % 12),
    };
  });
}
