import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// This gallery displays the four text modules of the public example capsule.
// Read from an actual export, including its manifest, so the viewer cannot
// silently substitute the donor's code or hand-drawn dependency relationships.
const capsule = process.argv[2];
if (!capsule) throw new Error('Usage: node scripts/build-source-view.mjs <exported-queue-directory>');
const root = path.resolve(capsule, 'source');
const manifest = JSON.parse(await readFile(path.join(capsule, 'actlift.manifest.json'), 'utf8'));
const names = new Set(manifest.files.map((file) => file.path));
const modules = [];
for (const { path: file, sha256 } of manifest.files) {
  const local = path.resolve(root, file);
  if (!local.startsWith(root + path.sep)) throw new Error('Unexpected source path: ' + file);
  const bytes = await readFile(local);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, file);
  const source = bytes.toString('utf8');
  const imports = [];
  if (/\.[jt]sx?$/.test(file)) {
    for (const statement of ts.preProcessFile(source, true, true).importedFiles) {
      const spec = statement.fileName;
      if (!spec.startsWith('.')) continue;
      const base = path.posix.join(path.posix.dirname(file), spec);
      const target = [base, ...['.tsx', '.ts', '.jsx', '.js'].map((ext) => base + ext)].find((candidate) =>
        names.has(candidate),
      );
      if (!target) throw new Error('Unresolved import in example capsule: ' + spec);
      imports.push(target);
    }
  }
  modules.push({ file, sha256, imports, source });
}
const destination = fileURLToPath(new URL('../site/source/', import.meta.url));
await mkdir(destination, { recursive: true });
await writeFile(
  path.join(destination, 'snapshot.json'),
  JSON.stringify(
    {
      entry: manifest.boundary.file,
      callbacks: manifest.contract.callbacks,
      persist: manifest.contract.persist,
      modules,
    },
    null,
    2,
  ) + '\n',
);
console.log('Staged ' + modules.length + ' hash-verified modules from ' + capsule);
