// One playlist, read as text through the run's own egress guard (the same loopback proxy yt-dlp is
// given, which in the worker chains to `highlight-egress`). https on 443 only, TLS verified, a few
// redirects each asked of the guard again, a byte cap and a time limit. Nothing is stored or logged.

import { type IncomingMessage, request } from 'node:http';
import { isIP } from 'node:net';
import { connect } from 'node:tls';

import {
  openEgressTunnel,
  parseEgressUpstream,
} from '../../../sources/utilities/egress-upstream.utility';
import {
  HIGHLIGHT_PLAYLIST_MAX_BYTES,
  HIGHLIGHT_PLAYLIST_MAX_REDIRECTS,
  HIGHLIGHT_PLAYLIST_REDIRECT_STATUSES,
  HIGHLIGHT_PLAYLIST_TIMEOUT_MS,
  HIGHLIGHT_PLAYLIST_USER_AGENT,
} from '../constants/highlight-duration.constants';
import type { HighlightPlaylistReply } from '../types/highlight-media-module.types';

/** https, the default port, a host name and no credentials; anything else is never asked for. */
function fetchable(url: URL): boolean {
  const plain = url.username === '' && url.password === '' && url.port === '';
  const named = isIP(url.hostname) === 0 && !url.hostname.startsWith('[');
  return url.protocol === 'https:' && plain && named;
}

function body(response: IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    response.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > HIGHLIGHT_PLAYLIST_MAX_BYTES) {
        response.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    response.on('error', () => resolve(null));
    response.on('aborted', () => resolve(null));
  });
}

async function get(
  proxyUrl: string,
  url: URL,
  signal: AbortSignal,
): Promise<HighlightPlaylistReply | null> {
  const proxy = parseEgressUpstream(proxyUrl);
  if (proxy === null) return null;
  const target = { host: url.hostname, port: 443 };
  const tunnel = await openEgressTunnel(proxy, target, HIGHLIGHT_PLAYLIST_TIMEOUT_MS);
  const socket = tunnel.socket;
  if (socket === null) return null;
  const secured = connect({ socket, servername: url.hostname });
  try {
    return await new Promise((resolve) => {
      const outgoing = request({
        createConnection: () => secured,
        path: `${url.pathname}${url.search}`,
        headers: {
          host: url.host,
          'user-agent': HIGHLIGHT_PLAYLIST_USER_AGENT,
          connection: 'close',
        },
        setHost: false,
        signal,
      });
      secured.on('error', () => resolve(null));
      outgoing.on('error', () => resolve(null));
      outgoing.on('response', (response) => {
        void body(response).then((text) =>
          resolve({
            status: response.statusCode ?? 0,
            location: response.headers.location ?? null,
            text,
          }),
        );
      });
      outgoing.end();
    });
  } finally {
    secured.destroy();
    socket.destroy();
  }
}

/** The playlist's text, or null when it could not be read within every limit. */
export async function fetchHighlightPlaylist(
  proxyUrl: string,
  link: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const timeout = AbortSignal.timeout(HIGHLIGHT_PLAYLIST_TIMEOUT_MS);
  const limited = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
  let url = URL.canParse(link) ? new URL(link) : null;
  for (let hop = 0; url !== null && hop <= HIGHLIGHT_PLAYLIST_MAX_REDIRECTS; hop += 1) {
    if (!fetchable(url) || limited.aborted) return null;
    const reply = await get(proxyUrl, url, limited);
    if (reply === null) return null;
    if (reply.status === 200) return reply.text;
    const redirected = HIGHLIGHT_PLAYLIST_REDIRECT_STATUSES.has(reply.status);
    const next = redirected ? reply.location : null;
    url = next !== null && URL.canParse(next, url) ? new URL(next, url) : null;
  }
  return null;
}
