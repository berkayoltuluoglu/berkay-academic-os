import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const publicFiles = Object.freeze([
  'index.html', 'style.css', 'app.mjs', 'core.mjs', 'finance.mjs', 'statements.mjs', 'reminders.mjs', 'storage.mjs', 'api.mjs', 'config.js',
  'manifest.webmanifest', 'sw.js', 'assets/logo.png', 'assets/logo-256.png',
  'assets/logo-32.png', 'vendor/supabase.js', 'vendor/NOTICE.md',
]);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export async function buildMobile(root = projectRoot) {
  const resolvedRoot = await realpath(root);
  const source = path.join(resolvedRoot, 'mobile');
  const destination = path.join(resolvedRoot, 'build', 'mobile-site');
  // Only this generated subdirectory may be removed. Refuse junctions/symlinks
  // so a local build cannot erase or publish files outside the intended tree.
  for (const directory of [source, path.join(resolvedRoot, 'build'), destination]) {
    try { if ((await lstat(directory)).isSymbolicLink()) throw new Error(`Refusing linked directory: ${directory}`); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (!destination.startsWith(resolvedRoot + path.sep) || destination === source)
    throw new Error('Unexpected publication destination');
  const content = new Map(), hash = createHash('sha256');
  for (const name of publicFiles) {
    const isNotice = name === 'vendor/NOTICE.md';
    const allowedSource = isNotice ? path.join(resolvedRoot, 'docs', 'simdi', 'lisanslar') : source;
    const file = isNotice ? path.join(allowedSource, 'supabase.md') : path.join(source, name);
    const canonical = await realpath(file);
    if (!canonical.startsWith(allowedSource + path.sep) || (await lstat(file)).isSymbolicLink())
      throw new Error(`Refusing linked publication file: ${name}`);
    const bytes = await readFile(file); content.set(name, bytes);
    hash.update(name).update('\0').update(bytes).update('\0');
  }
  const shellHash = hash.digest('hex').slice(0, 20);
  const worker = content.get('sw.js').toString('utf8');
  if (!/^const CACHE = 'academic-os-mobile-shell-[^']+';/m.test(worker))
    throw new Error('Service worker cache declaration was not found');
  content.set('sw.js', Buffer.from(worker.replace(/^const CACHE = 'academic-os-mobile-shell-[^']+';/m,
    `const CACHE = 'academic-os-mobile-shell-${shellHash}';`)));
  await rm(destination, { recursive: true, force: true });
  for (const [name, bytes] of content) {
    const file = path.join(destination, name); await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  await writeFile(path.join(destination, '.nojekyll'), '');
  return { destination, shellHash, files: publicFiles.length + 1 };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildMobile();
  console.log(`Mobile publication: ${result.files} files, shell ${result.shellHash}`);
  console.log(result.destination);
}
