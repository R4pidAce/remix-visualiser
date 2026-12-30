import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const web = fileURLToPath(new URL('../web/', import.meta.url));

test('the installed app saves every file it needs to open offline', () => {
  const saved = [...readFileSync(join(web, 'sw.js'), 'utf8').match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const file of saved) assert.ok(existsSync(join(web, file)), `${file} is listed but missing`);
  for (const folder of ['css', 'js', 'js/engine', 'vendor']) {
    for (const name of readdirSync(join(web, folder))) {
      const info = statSync(join(web, folder, name));
      if (!info.isFile() || !info.size || name.endsWith('.txt')) continue;
      assert.ok(saved.includes(`${folder}/${name}`), `${folder}/${name} is missing from sw.js`);
    }
  }
});
