// A tiny stand-in for production's nginx: /api/v1/ goes to the fake API, everything else to the Next server.
// Next's own rewrites() must stay out of the build: with them present the locale proxy runs twice and the page renders in English.
import { createServer, request } from 'node:http';

const [listen, webPort, apiPort] = process.argv.slice(2).map(Number);
createServer((incoming, outgoing) => {
  const port = incoming.url?.startsWith('/api/v1/') ? apiPort : webPort;
  const forwarded = request(
    {
      host: '127.0.0.1',
      port,
      path: incoming.url,
      method: incoming.method,
      headers: incoming.headers,
    },
    (answer) => {
      outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(outgoing);
    },
  );
  forwarded.on('error', () => {
    outgoing.writeHead(502).end();
  });
  incoming.pipe(forwarded);
}).listen(listen, '127.0.0.1');
