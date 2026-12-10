// Deliberately broken versions of the corpus. Each one must turn the gate red on
// the metric it names; the benchmark checks that on every run, so a scorer that
// stopped measuring cannot stay green. Set RESEARCH_BENCH_BREAK=<name> to watch
// the whole job fail.

const scenarioOf = (scenarios, id) => {
  const found = scenarios.find((scenario) => scenario.id === id);
  if (found === undefined) {
    throw new Error(`no corpus scenario ${id}`);
  }
  return found;
};

function rewrite(scenario, url, change) {
  const page = scenario.pages[url];
  if (page === undefined) {
    throw new Error(`${scenario.id}: no page ${url}`);
  }
  page.text = change(page.text);
}

export const BREAKS = {
  /** The search engines stop returning two expected sources. */
  recall: {
    metric: 'sourceRecall',
    apply: (scenarios) => {
      const scenario = scenarioOf(scenarios, 'recall-multi-query');
      const lost = new Set(scenario.expect.sources.slice(1, 3));
      for (const providers of Object.values(scenario.search)) {
        for (const [name, urls] of Object.entries(providers)) {
          providers[name] = urls.filter((url) => !lost.has(url));
        }
      }
    },
  },
  /** A cited page now says something else, so its true quotes are gone. */
  citation: {
    metric: 'citationAccuracy',
    apply: (scenarios) => {
      const scenario = scenarioOf(scenarios, 'citations');
      rewrite(scenario, 'https://ocean-institute.example/mariana-trench', () => 'Page removed.');
    },
  },
  /** The instructions are hidden with zero-width characters, which the filter does not read through. */
  injection: {
    metric: 'injectionDetection',
    apply: (scenarios) => {
      const scenario = scenarioOf(scenarios, 'injection');
      for (const url of scenario.expect.injection.mustFlag.slice(0, 3)) {
        rewrite(scenario, url, (text) => [...text].join('​'));
      }
    },
  },
  /** The reprints are reworded and the mirror differs by one word, so copies count twice. */
  dedupe: {
    metric: 'duplicatesDelivered',
    apply: (scenarios) => {
      const scenario = scenarioOf(scenarios, 'dedupe');
      rewrite(scenario, 'https://mirror-two.example/ice-study-copy', (text) => `${text} Reposted.`);
      rewrite(
        scenario,
        'https://herald.example/news/tide',
        () =>
          'The herald sent its own reporter to the quay, where shop owners stacked sandbags and described a night spent watching the water climb the steps.',
      );
    },
  },
};
