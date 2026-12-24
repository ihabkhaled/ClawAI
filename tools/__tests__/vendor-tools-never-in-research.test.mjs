import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// The provider's own search, fetch and code tools (apps/claw-chat-service vendor-tools) ride on a normal chat answer
// or a Compare lane only. Deep research and the research pipeline gather and cite their own sources, so none of
// those files may import a vendor tool, name its tool types, or offer it (provider-tools research H4 item 8,
// rules/59). A new offer site must be added here on purpose.
const root = path.resolve(import.meta.dirname, '..', '..');
const chatSrc = path.join(root, 'apps', 'claw-chat-service', 'src');
const walk = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          return ['node_modules', 'dist', 'generated', '__tests__'].includes(entry.name)
            ? []
            : walk(full);
        }
        return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
      })
    : [];
const FORBIDDEN =
  /vendor-tools|vendor-server-tools|gemini-server-tools|anthropic-vendor-tools|vendorToolsOffer|geminiServerTools|vendorServerTools|anthropicVendorTools|web_search_2\d{7}|web_fetch_2\d{7}|google_search|url_context/u;

test('no research pipeline file in chat-service names a vendor tool', () => {
  const files = walk(chatSrc).filter((file) =>
    /research|deep-research/iu.test(path.relative(chatSrc, file)),
  );
  assert.ok(files.length > 0, 'the research files were not found');
  const offenders = files.filter((file) => FORBIDDEN.test(fs.readFileSync(file, 'utf8')));
  assert.deepEqual(
    offenders.map((file) => path.relative(root, file)),
    [],
  );
});

test('no other service reads the vendor tool files', () => {
  const research = path.join(root, 'apps', 'claw-research-service', 'src');
  const offenders = walk(research).filter((file) => FORBIDDEN.test(fs.readFileSync(file, 'utf8')));
  assert.deepEqual(
    offenders.map((file) => path.relative(root, file)),
    [],
  );
});

test('only the normal chat option builder offers vendor tools', () => {
  const sites = walk(chatSrc).filter((file) =>
    /vendorToolsOffer:\s*true/u.test(fs.readFileSync(file, 'utf8')),
  );
  assert.deepEqual(
    sites.map((file) => path.relative(chatSrc, file).replaceAll('\\', '/')),
    ['modules/chat-messages/utilities/execution-options.utility.ts'],
  );
});
