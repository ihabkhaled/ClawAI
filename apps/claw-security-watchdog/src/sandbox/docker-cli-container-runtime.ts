import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

import type { ContainerHandle, ContainerRuntime, ReplayObservation } from './container-runtime';
import type { RunnableReproductionTarget } from './types';

const execFileAsync = promisify(execFile);

function generateDisposableCredential(): string {
  return randomBytes(24).toString('hex');
}

/**
 * Real `ContainerRuntime` backed by the Docker CLI. Spins up a minimal,
 * network-isolated, ephemeral container per reproduction attempt — with
 * freshly generated disposable credentials, never the caller's real ones —
 * and tears it down unconditionally afterward (teardown is `SandboxRunner`'s
 * job, via `destroyContainer`).
 *
 * Deliberately NOT used by any unit test — tests inject a fake
 * `ContainerRuntime` instead, so the suite never touches a real Docker
 * daemon (see `__tests__/sandbox-runner.spec.ts`).
 */
export class DockerCliContainerRuntime implements ContainerRuntime {
  async createContainer(target: RunnableReproductionTarget): Promise<ContainerHandle> {
    const name = `clawai-watchdog-sandbox-${randomUUID()}`;
    const env: Record<string, string> = {
      ...target.sandboxEnv,
      SANDBOX_RUN_ID: name,
      SANDBOX_DISPOSABLE_TOKEN: generateDisposableCredential(),
    };
    const envArgs = Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`]);

    const { stdout } = await execFileAsync('docker', [
      'run',
      '-d',
      '--name',
      name,
      '--label',
      'clawai-watchdog-sandbox=true',
      // No network access beyond the container's own loopback interface —
      // this is the isolation boundary. Even a fully successful exploit
      // inside this container cannot reach anything else, prod included.
      '--network',
      'none',
      ...envArgs,
      target.sandboxImage,
    ]);

    return { id: stdout.trim() };
  }

  async replay(
    handle: ContainerHandle,
    target: RunnableReproductionTarget,
  ): Promise<ReplayObservation> {
    // Replayed over the container's own loopback interface only (see the
    // `--network none` above) via `docker exec` — never dialed from the
    // host, never dialed out anywhere else.
    if (target.kind === 'http-replay') {
      const { request } = target;
      const headerArgs = Object.entries(request.headers).flatMap(([key, value]) => [
        '-H',
        `${key}: ${value}`,
      ]);
      const bodyArgs = request.body !== null ? ['-d', request.body] : [];
      const { stdout } = await execFileAsync('docker', [
        'exec',
        handle.id,
        'curl',
        '-s',
        '-i',
        '-X',
        request.method,
        ...headerArgs,
        ...bodyArgs,
        `http://127.0.0.1${request.path}`,
      ]);
      // This generic CLI runtime only replays and captures raw evidence; it
      // cannot itself know whether a given finding's vulnerability
      // triggered — that requires finding-specific detection logic the
      // caller must supply via its own ContainerRuntime. Until then it
      // conservatively reports `false` rather than manufacturing a verdict,
      // so this subsystem never produces a false "confirmed" on its own.
      return {
        vulnerabilityTriggered: false,
        details: `replayed ${request.method} ${request.path}; response: ${stdout.slice(0, 2000)}`,
      };
    }

    // Base64-encoded so the payload can never be misread as shell syntax by
    // the `sh -c` invocation below, regardless of what characters the
    // sanitized args happen to contain.
    const encodedArgs = Buffer.from(JSON.stringify(target.sanitizedArgs), 'utf8').toString(
      'base64',
    );
    const { stdout } = await execFileAsync('docker', [
      'exec',
      handle.id,
      'sh',
      '-c',
      `echo ${encodedArgs} | base64 -d`,
    ]);
    return {
      vulnerabilityTriggered: false,
      details: `replayed MCP tool call "${target.toolName}"; sandbox echoed: ${stdout.slice(0, 2000)}`,
    };
  }

  async destroyContainer(handle: ContainerHandle): Promise<void> {
    await execFileAsync('docker', ['rm', '-f', handle.id]);
  }
}
