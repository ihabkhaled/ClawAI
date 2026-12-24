// Stands in for dist/job-child.js. The first secret says how to misbehave.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

process.once('message', ({ spec, workDir }) => {
  const mode = spec.secrets?.mode;
  if (mode === 'crash') {
    process.exit(1);
  }
  if (mode === 'spin') {
    // A parser stuck on hostile bytes: the event loop never comes back.
    for (;;);
  }
  if (mode === 'hang') {
    const grandchild = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
      stdio: 'ignore',
    });
    writeFileSync(path.join(spec.secrets.pidDir, 'pid'), String(grandchild.pid));
    return;
  }
  // The file first: the worker looks for it the moment it hears of it.
  writeFileSync(path.join(workDir, 'env.json'), JSON.stringify(Object.keys(process.env)));
  process.send({
    ok: true,
    outputs: [{ path: path.join(workDir, 'env.json'), format: 'json', bytes: 0 }],
  });
});
