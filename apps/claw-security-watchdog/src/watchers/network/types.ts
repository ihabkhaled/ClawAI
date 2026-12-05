/** Shared types for the network/firewall watcher. Pure data — no I/O here. */

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/**
 * Everything that shells out in this watcher takes one of these instead of calling
 * `child_process` directly, so the detection logic can be unit-tested with fake data
 * and never touches a real shell or network socket in tests.
 */
export type CommandRunner = (command: string, args: readonly string[]) => Promise<CommandResult>;

export interface OutboundConnection {
  containerName: string;
  remoteAddress: string;
  remotePort: number;
  protocol: 'tcp' | 'udp';
}

export interface EgressAllowRule {
  /** Matched with `containerName.includes(containerPattern)`. */
  containerPattern: string;
  reason: string;
}
