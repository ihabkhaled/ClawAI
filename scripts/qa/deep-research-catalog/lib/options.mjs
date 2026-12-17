// Defaults and the command line. Every number the probe uses is here and can be changed on the command line.
// (rule 76 covers the product's registry settings; this is a QA tool that runs from a terminal, so its numbers are flags.)
export const DEFAULTS = {
  concurrency: 4, // requests in flight at once, over all hosts
  hostDelayMs: 1500, // pause between two requests to the same host (a larger robots.txt Crawl-delay wins)
  maxCrawlDelayMs: 10_000, // the longest Crawl-delay we wait for
  timeoutMs: 10_000,
  maxBytes: 2 * 1024 * 1024,
  maxRedirects: 5,
  minTextChars: 200, // "real text": a page or a feed or an API answer with at least this much
  postMinTextChars: 60, // the same for one social post, which is short by nature
  crawlPages: 3,
};

const NUMBER_FLAGS = {
  '--concurrency': 'concurrency',
  '--host-delay-ms': 'hostDelayMs',
  '--max-crawl-delay-ms': 'maxCrawlDelayMs',
  '--timeout-ms': 'timeoutMs',
  '--max-bytes': 'maxBytes',
  '--max-redirects': 'maxRedirects',
  '--min-text-chars': 'minTextChars',
  '--post-min-text-chars': 'postMinTextChars',
  '--crawl-pages': 'crawlPages',
  '--limit': 'limit',
};
const TEXT_FLAGS = {
  '--sites': 'sites',
  '--out': 'out',
  '--label': 'label',
  '--only': 'only',
  '--fetch-api': 'fetchApi',
  '--fetch-token-env': 'fetchTokenEnv',
  '--fetch-user-id': 'fetchUserId',
  '--search-config': 'searchConfig',
};

export function parseArgs(argv) {
  const options = { ...DEFAULTS, fresh: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--fresh') {
      options.fresh = true;
    } else if (flag === '--help' || flag === '-h') {
      options.help = true;
    } else if (NUMBER_FLAGS[flag] !== undefined || TEXT_FLAGS[flag] !== undefined) {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`${flag} needs a value`);
      }
      if (NUMBER_FLAGS[flag] !== undefined) {
        const number = Number(value);
        if (!Number.isFinite(number) || number < 0) {
          throw new Error(`${flag} needs a number, got ${value}`);
        }
        options[NUMBER_FLAGS[flag]] = number;
      } else {
        options[TEXT_FLAGS[flag]] = value;
      }
    } else {
      throw new Error(`unknown option ${flag}`);
    }
  }
  options.concurrency = Math.max(1, Math.floor(options.concurrency));
  return options;
}

export const HELP = `Deep research catalogue probe

  node scripts/qa/deep-research-catalog/probe.mjs --sites <sites.json> --out <folder> [options]

  --sites <file>          JSON list of sites (see README.md)
  --out <folder>          where rows.jsonl, summary.md and summary.json go (resumed when it already holds rows)
  --label <text>          a name for the run, shown in the summary
  --limit <n>             probe only the first n sites       --only a.com,b.org   probe only these domains
  --fresh                 ignore rows already in the folder  --concurrency <n>    requests in flight (default ${DEFAULTS.concurrency})
  --host-delay-ms <n>     pause per host (default ${DEFAULTS.hostDelayMs})            --timeout-ms <n>      (default ${DEFAULTS.timeoutMs})
  --max-bytes <n>         body cap (default ${DEFAULTS.maxBytes})           --min-text-chars <n>  real-text threshold (default ${DEFAULTS.minTextChars})
  M2, the product's fetch route:  --fetch-api <local address> --fetch-token-env <ENV NAME> --fetch-user-id <id>
  M5, search discovery:           --search-config <engines.json>   (keys are read from the environment by name)
`;
