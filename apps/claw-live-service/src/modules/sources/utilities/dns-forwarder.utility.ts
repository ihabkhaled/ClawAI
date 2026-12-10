import { createSocket, type Socket as DatagramSocket, type RemoteInfo } from 'node:dgram';
import { connect, createServer, type Server, type Socket } from 'node:net';

import { EGRESS_DNS_MAX_IN_FLIGHT, EGRESS_DNS_TIMEOUT_MS } from '../constants/egress.constants';
import type { DnsForwarder, EgressTarget } from '../types/egress.types';

/**
 * Relays DNS questions, UDP and TCP, to one resolver (this container's own). For the scraper
 * sidecars (TD-047): their network is internal, so Docker answers no public name there, and two of
 * them resolve a name before they ask the egress proxy for it. An answer opens nothing: they have
 * no route out, and the proxy resolves and judges every name again itself. It logs nothing.
 */
export async function startDnsForwarder(
  listen: EgressTarget,
  resolver: EgressTarget,
): Promise<DnsForwarder> {
  const pending = new Set<DatagramSocket>();
  const udp = createSocket('udp4');
  udp.on('message', (question, client) => relayQuestion(udp, resolver, question, client, pending));
  await new Promise<void>((resolve, reject) => {
    udp.once('error', reject);
    udp.bind(listen.port, listen.host, () => resolve());
  });
  const { port } = udp.address();
  const tcp = createServer((client) => relayStream(client, resolver));
  tcp.maxConnections = EGRESS_DNS_MAX_IN_FLIGHT;
  await new Promise<void>((resolve, reject) => {
    tcp.once('error', (error) => {
      udp.close();
      reject(error);
    });
    tcp.listen(port, listen.host, () => resolve());
  });
  return { port, close: () => closeBoth(udp, tcp, pending) };
}

/** One question, one socket: the first answer goes back to whoever asked. */
function relayQuestion(
  server: DatagramSocket,
  resolver: EgressTarget,
  question: Buffer,
  client: RemoteInfo,
  pending: Set<DatagramSocket>,
): void {
  if (pending.size >= EGRESS_DNS_MAX_IN_FLIGHT) return;
  const outgoing = createSocket('udp4');
  pending.add(outgoing);
  const finish = (): void => {
    clearTimeout(timer);
    if (pending.delete(outgoing)) outgoing.close();
  };
  const timer = setTimeout(finish, EGRESS_DNS_TIMEOUT_MS);
  outgoing.on('error', finish);
  outgoing.once('message', (answer) => {
    server.send(answer, client.port, client.address);
    finish();
  });
  outgoing.send(question, resolver.port, resolver.host);
}

/** The TCP retry of an answer too large for one datagram. */
function relayStream(client: Socket, resolver: EgressTarget): void {
  const outgoing = connect({ host: resolver.host, port: resolver.port });
  const end = (): void => {
    client.destroy();
    outgoing.destroy();
  };
  for (const socket of [client, outgoing]) {
    socket.setTimeout(EGRESS_DNS_TIMEOUT_MS, end);
    socket.on('error', end);
    socket.on('close', end);
  }
  client.pipe(outgoing);
  outgoing.pipe(client);
}

async function closeBoth(
  udp: DatagramSocket,
  tcp: Server,
  pending: Set<DatagramSocket>,
): Promise<void> {
  for (const socket of pending) socket.close();
  pending.clear();
  await new Promise<void>((resolve) => udp.close(() => resolve()));
  await new Promise<void>((resolve) => tcp.close(() => resolve()));
}
