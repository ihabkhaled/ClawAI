import { assessProductionRisk } from './prod-guard';
import type { ContainerHandle, ContainerRuntime } from './container-runtime';
import type { ReproductionResult, ReproductionTarget } from './types';

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Tries to safely confirm or rule out a suspicious finding — an
 * injection-shaped request, a suspicious MCP tool call, etc — by replaying
 * it against an isolated, throwaway sandbox container. The goal is to
 * reduce false alarms BEFORE a human is paged, never to touch real
 * production data or the real production host.
 */
export class SandboxRunner {
  constructor(private readonly runtime: ContainerRuntime) {}

  async run(target: ReproductionTarget): Promise<ReproductionResult> {
    if (target.kind === 'not-reproducible') {
      return { reproduced: null, evidence: 'not reproducible, pass through to alerting' };
    }

    // Hard safety rule, enforced before a single container is created: a
    // target that even resembles production is refused, not attempted. We
    // would rather over-refuse a safe target than risk a bug here turning
    // "safe reproduction" into the very attack it was meant to rule out,
    // run against the real system instead of a throwaway clone.
    const risk = assessProductionRisk(target);
    if (risk.isProductionLike) {
      return { reproduced: false, evidence: 'refused: target resembles production' };
    }

    let handle: ContainerHandle | undefined;
    try {
      handle = await this.runtime.createContainer(target);
      const observation = await this.runtime.replay(handle, target);
      return { reproduced: observation.vulnerabilityTriggered, evidence: observation.details };
    } catch (error) {
      return {
        reproduced: false,
        evidence: `reproduction attempt failed: ${toErrorMessage(error)}`,
      };
    } finally {
      // Teardown must ALWAYS happen, even if createContainer/replay threw —
      // a leaked sandbox container is itself a liability we cannot accept.
      // A teardown failure must never mask the result computed above and
      // must never escape run() as an unhandled rejection.
      if (handle) {
        try {
          await this.runtime.destroyContainer(handle);
        } catch {
          // Intentionally swallowed: cleanup is best-effort, never fatal here.
        }
      }
    }
  }
}
