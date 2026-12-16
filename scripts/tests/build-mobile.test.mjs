import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildMobile, publicFiles } from '../build-mobile.mjs';

test('publication excludes development files and updates only the generated shell cache', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'academic-os-publish-'));
  try {
    for (const file of publicFiles) {
      if (file === 'vendor/NOTICE.md') {
        const notice = path.join(root, 'docs', 'simdi', 'lisanslar', 'supabase.md');
        await mkdir(path.dirname(notice), { recursive: true });
        await writeFile(notice, 'licensed third-party fixture');
        continue;
      }
      await mkdir(path.dirname(path.join(root, 'mobile', file)), { recursive: true });
      await writeFile(path.join(root, 'mobile', file), file === 'sw.js'
        ? "const CACHE = 'academic-os-mobile-shell-v1';\n" : `fixture ${file}`);
    }
    await mkdir(path.join(root, 'mobile', 'tests'), { recursive: true });
    await writeFile(path.join(root, 'mobile', 'tests', 'not-public.mjs'), 'test-only');
    await writeFile(path.join(root, 'mobile', '.env'), 'not-public');
    await writeFile(path.join(root, 'mobile', 'dev-server.mjs'), 'not-public');
    const first = await buildMobile(root);
    assert.equal(first.files, 18);
    assert.equal(await readFile(path.join(first.destination, 'vendor/NOTICE.md'), 'utf8'), 'licensed third-party fixture');
    assert.ok(!(await readdir(first.destination)).includes('tests'));
    assert.ok(!(await readdir(first.destination)).includes('.env'));
    assert.ok(!(await readdir(first.destination)).includes('dev-server.mjs'));
    assert.match(await readFile(path.join(first.destination, 'sw.js'), 'utf8'), new RegExp(first.shellHash));
    assert.equal(await readFile(path.join(root, 'mobile', 'sw.js'), 'utf8'), "const CACHE = 'academic-os-mobile-shell-v1';\n");
    const second = await buildMobile(root); assert.equal(first.shellHash, second.shellHash);
    await writeFile(path.join(root, 'mobile', 'app.mjs'), 'changed app');
    const third = await buildMobile(root); assert.notEqual(first.shellHash, third.shellHash);
  } finally {
    const resolved = path.resolve(root);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(resolved).startsWith('academic-os-publish-'));
    await rm(resolved, { recursive: true, force: true });
  }
});
