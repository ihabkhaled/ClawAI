/**
 * `node dist/own-pass/host-submit-cli.js` inside the watchdog container: reads one pass on stdin and
 * answers `accepted` or `refused <reason>`. The pass is never printed or logged.
 */
import { closeMongoConnection } from '../shared/mongo-client';
import { acceptHostPass } from './host-submit';
import { MongoAcceptedPassStore } from './own-pass-store';
import { OWN_PASS_MAX_TOKEN_CHARS } from './own-pass.constants';
import { OWN_PASS_PUBLIC_KEYS } from './public-keys';

async function readToken(): Promise<string> {
  let text = '';
  for await (const chunk of process.stdin) {
    text += String(chunk);
    // Stop reading early: anything this long is refused as malformed.
    if (text.length > OWN_PASS_MAX_TOKEN_CHARS + 2) break;
  }
  return text.trim();
}

async function main(): Promise<void> {
  try {
    const result = await acceptHostPass({
      token: await readToken(),
      publicKeys: OWN_PASS_PUBLIC_KEYS,
      nowMs: Date.now(),
      store: new MongoAcceptedPassStore(),
    });
    process.stdout.write(result.ok ? 'accepted\n' : `refused ${result.reason}\n`);
    process.exitCode = result.ok ? 0 : 1;
  } catch {
    // The error text can name the database and its password, so it is not repeated.
    process.stdout.write('refused store-unavailable\n');
    process.exitCode = 1;
  } finally {
    await closeMongoConnection();
  }
}

void main();
