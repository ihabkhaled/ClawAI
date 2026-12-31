import type { DeepEngineStats, DeepJobEngine } from '../types/deep-discovery.types';

type Tallies = Readonly<Record<string, DeepEngineStats>>;

export function addedEngineStats(first: Tallies, second: Tallies): Record<string, DeepEngineStats> {
  const total = new Map(Object.entries(first));
  for (const [id, add] of Object.entries(second)) {
    const before = total.get(id);
    total.set(id, {
      sent: (before?.sent ?? 0) + add.sent,
      answered: (before?.answered ?? 0) + add.answered,
      unique: (before?.unique ?? 0) + add.unique,
      ms: (before?.ms ?? 0) + add.ms,
    });
  }
  return Object.fromEntries(total);
}

/**
 * What an engine row has been worth to this job: new links only it found per request, scaled by how often it
 * answers, less for a slow or dear one. A row not asked yet ranks first, so it is sampled.
 */
export function engineScoreOf(
  stats: DeepEngineStats | undefined,
  callPriceMicroUsd: number,
): number {
  if (stats === undefined || stats.sent === 0) {
    return Number.POSITIVE_INFINITY;
  }
  const reliability = stats.answered / stats.sent;
  const evidence = (stats.unique + 1) / stats.sent;
  const seconds = stats.ms / stats.sent / 1000;
  const dollarsPerThousand = callPriceMicroUsd / 1000;
  return (reliability * evidence) / (1 + seconds / 10 + dollarsPerThousand / 10);
}

/**
 * Adaptive routing: the first `sampleQueries` queries of a job go to every row; after that each query goes to the
 * best `perQuery` rows and one of the others in turn, so a row that recovers is noticed. `asked` is what to send
 * now and `rest` is what to try when none of them answered, so no query is lost to routing.
 */
export function routeEngines(input: {
  engines: readonly DeepJobEngine[];
  stats: Tallies;
  sent: number;
  sampleQueries: number;
  perQuery: number;
}): { asked: DeepJobEngine[]; rest: DeepJobEngine[] } {
  const { engines, sent } = input;
  if (sent < input.sampleQueries || engines.length <= input.perQuery + 1) {
    return { asked: [...engines], rest: [] };
  }
  const stats = new Map(Object.entries(input.stats));
  const ranked = [...engines].sort((a, b) => {
    const left = engineScoreOf(stats.get(a.row.id), a.callPriceMicroUsd);
    const right = engineScoreOf(stats.get(b.row.id), b.callPriceMicroUsd);
    return left === right ? a.row.id.localeCompare(b.row.id) : right - left;
  });
  const others = ranked.slice(input.perQuery);
  const explorer = others.at(sent % Math.max(1, others.length));
  const asked = [...ranked.slice(0, input.perQuery), ...(explorer === undefined ? [] : [explorer])];
  return { asked, rest: others.filter((engine) => engine !== explorer) };
}
