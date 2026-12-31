import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Rule 46 §1 / ADR-132 enforcement: every chat-service path that publishes
 * `message.created` must carry the plan's `modelAccessMode` (and therefore
 * have resolved entitlements, which only `assertCanSendMessage` returns).
 * Routing treats a missing mode as "restricted to nothing", and the paths
 * that forgot it — regenerate, then edit-and-rerun — were found one at a time.
 * A new re-run path (continue, lane retry, send-to-lab) fails here until it
 * does the same.
 */
const SERVICES_DIR = join(__dirname, '..');
const PUBLISH = /publish(?:Confirmed)?\(EventPattern\.MESSAGE_CREATED,/g;
const PUBLISH_WINDOW = 1_600;

/**
 * Deliberate exceptions, each with its reason. Runtime V2 is the coding-agent
 * runtime: it resolves its own `allowedModels` through
 * `RuntimeV2RoutingSelection` and omits the mode, which routing reads as
 * restricted (fail-closed, never wider). Recorded in rule 46 §1.
 */
const ALLOWED_WITHOUT_ACCESS_MODE = new Set(['runtime-v2-run.service.ts']);

describe('every message.created publisher carries the plan access mode', () => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed in-repo source tree
  const files = readdirSync(SERVICES_DIR).filter((name) => name.endsWith('.service.ts'));
  const publishers = files.flatMap((name) => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed in-repo source file
    const source = readFileSync(join(SERVICES_DIR, name), 'utf8');
    return [...source.matchAll(PUBLISH)].map((match) => ({
      name,
      window: source.slice(match.index, match.index + PUBLISH_WINDOW),
    }));
  });

  it('finds the known publishers', () => {
    expect(publishers.length).toBeGreaterThanOrEqual(4);
  });

  it.each(publishers.filter((entry) => !ALLOWED_WITHOUT_ACCESS_MODE.has(entry.name)))(
    '$name publishes modelAccessMode with message.created',
    ({ window }) => {
      expect(window).toMatch(/modelAccessMode/);
      // ADR-350: what the user's credit hides and opens, or routing swaps a model they picked.
      expect(window).toMatch(/creditAccess|creditModelAccessFields/);
    },
  );

  // The routed answer carries no token, so every publisher saves which app asked
  // before the event goes out (shared meter M2).
  it('saves the client before every publisher', () => {
    const missing = files.filter((name) => {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed in-repo source file
      const source = readFileSync(join(SERVICES_DIR, name), 'utf8');
      const published = [...source.matchAll(PUBLISH)].length;
      const direct = [...source.matchAll(/this\.turnClients\?\.remember\(/g)].length;
      // `rerunEventFields` saves the client for the re-runs; its own save is not a publisher's.
      const viaRerun = [...source.matchAll(/await this\.rerunEventFields\(/g)].length;
      const remembered = viaRerun === 0 ? direct : direct - 1 + viaRerun;
      return remembered < published;
    });

    expect(missing).toEqual([]);
  });

  // 2026-11-23: the main send carried the mode but not the classes, so routing saw a Free
  // (ALLOW_COST_CLASSES) user as allowed nothing and offered a picked model no substitute.
  it.each(publishers.filter((entry) => !ALLOWED_WITHOUT_ACCESS_MODE.has(entry.name)))(
    '$name publishes allowedCostClasses with message.created',
    ({ window }) => {
      expect(window).toMatch(/allowedCostClasses/);
    },
  );
});
