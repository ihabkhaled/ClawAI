/** Shared types for the network/firewall watcher. Pure data, no I/O here. */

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

/** One fail2ban jail as the host collector's `fail2ban.json` reports it. */
export interface JailStatus {
  jail: string;
  currentlyFailed: number;
  totalFailed: number;
  currentlyBanned: number;
  totalBanned: number;
  bannedIPs: string[];
}
