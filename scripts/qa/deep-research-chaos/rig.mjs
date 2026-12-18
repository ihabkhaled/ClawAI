#!/usr/bin/env node
// Brings the throwaway rig up or down.
//   node rig.mjs up      infrastructure, image, migration, API, fake vendors registered, switch on
//   node rig.mjs down    removes every drfin- container and network
//   node rig.mjs status
import * as rig from './lib/rig.mjs';

const command = process.argv[2] ?? 'status';
const reason = rig.unavailableReason();
if (command === 'down') {
  rig.down();
  console.log('down: every drfin- container and network is removed');
} else if (reason !== null) {
  console.log(`SKIPPED: ${reason}`);
} else if (command === 'up') {
  await rig.up();
  rig.buildImage();
  rig.migrate();
  await rig.startApi();
  console.log(JSON.stringify(await rig.registerVendors()));
  console.log(JSON.stringify((await rig.setSettings({ enabled: true })).json?.settings?.enabled));
  console.log('up');
} else {
  console.log(
    rig.tryDocker(['ps', '--filter', 'name=^drfin-', '--format', '{{.Names}} {{.Status}}']) ?? '',
  );
}
