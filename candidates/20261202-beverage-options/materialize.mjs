import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const candidate = import.meta.dirname;
const staffBase = resolve(candidate, '../../releases/pos-20261202-staff-recovery');
const backendBase = resolve(candidate, '../../releases/pos-20261202-print-bill');
const manifest = JSON.parse(readFileSync(join(candidate, 'manifest.json')));
assert.equal(process.argv.length, 3, 'Pass a new output directory');
const target = resolve(process.argv[2]);
assert(!existsSync(target), 'Use a new output directory');
const fingerprint = bytes => createHash('sha256').update(bytes).digest('hex');

for (const [name, hashes] of Object.entries(manifest.changedSourceFiles)) {
  const original = join(name.startsWith('staff/') ? staffBase : backendBase, name);
  assert.equal(existsSync(original) ? fingerprint(readFileSync(original)) : null, hashes.before, name);
  assert.equal(fingerprint(readFileSync(join(candidate, name))), hashes.after, name);
}
for (const part of ['staff', 'tools', 'continuity', ...Object.keys(manifest.functionTargets).map(n => 'backend/'+n)]) {
  cpSync(join(part.startsWith('backend/') ? backendBase : staffBase, part), join(target, part), {
    recursive: true, filter: path => !['node_modules', 'dist', 'dist-customer'].includes(path.split('/').at(-1))
      && !path.split('/').at(-1).startsWith('.env'),
  });
}
for (const [name] of Object.entries(manifest.changedSourceFiles)) {
  const output = join(target, name);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, readFileSync(join(candidate, name)));
}
mkdirSync(join(target, 'evidence'), { recursive: true });
console.log('Prepared the isolated Staff and Function development source at', target);
