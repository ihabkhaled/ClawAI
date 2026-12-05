import type { RunnableReproductionTarget } from './types';

/** Opaque handle to a running sandbox container, returned by `createContainer`. */
export interface ContainerHandle {
  id: string;
}

/** What was observed after replaying the suspicious input in the sandbox. */
export interface ReplayObservation {
  /** Whether the suspected vulnerability actually triggered. */
  vulnerabilityTriggered: boolean;
  /** Human-readable evidence backing that verdict (log lines, response diff, etc). */
  details: string;
}

/**
 * Injectable boundary around whatever actually creates, drives and destroys
 * the sandbox container. Production code talks to Docker (see
 * `docker-cli-container-runtime.ts`); unit tests inject a fake implementation
 * so the suite never spins up a real container.
 */
export interface ContainerRuntime {
  /** Boots a fresh, isolated, throwaway container for this one reproduction attempt. */
  createContainer(target: RunnableReproductionTarget): Promise<ContainerHandle>;

  /** Replays the suspicious input against the running container and reports what happened. */
  replay(handle: ContainerHandle, target: RunnableReproductionTarget): Promise<ReplayObservation>;

  /** Tears the container down. Called unconditionally by `SandboxRunner`, even on error. */
  destroyContainer(handle: ContainerHandle): Promise<void>;
}
