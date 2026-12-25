import { describe, expect, it } from 'vitest';

import { StatusComponent } from '../../enums/status-component.enum';
import { deriveDependencyResults } from '../../utilities/dependency-health.utility';
import { DEPENDENCY_PROBES } from '../health.constants';
import { COMPONENT_MEMBERS } from '../status-page.constants';

/** The processes with no edge or no route from here, each reported by the one service that reaches it. */
const PROCESSES = [
  ['highlight-worker', 'live-service', 'highlightWorker', StatusComponent.PLATFORM],
  ['video-downloader', 'live-service', 'videoDownloader', StatusComponent.PLATFORM],
  ['research-browser', 'research-service', 'researchBrowser', StatusComponent.RESEARCH],
] as const;

describe('process dependency probes', () => {
  it.each(PROCESSES)('shows %s as %s reports it, up and down', (name, source, key, component) => {
    for (const status of ['up', 'down']) {
      const bodies = new Map([[source, { services: { [key]: status } }]]);

      expect(deriveDependencyResults(DEPENDENCY_PROBES, bodies)).toEqual([
        expect.objectContaining({ name, status }),
      ]);
    }
    expect(COMPONENT_MEMBERS.find((row) => row.component === component)?.services).toContain(name);
  });
});
