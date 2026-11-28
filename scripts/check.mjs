import { spawnSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
for (const dir of ['src', 'scripts', 'tests'])
  for (const name of await readdir(dir)) {
    if (!/\.(m?js)$/.test(name)) continue;
    const result = spawnSync(process.execPath, ['--check', `${dir}/${name}`], {
      stdio: 'inherit',
    });
    if (result.status) process.exit(result.status);
  }
