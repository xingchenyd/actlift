import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { extractSource } from '../src/extract.mjs';

function fixture(t, files) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'actlift-extract-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const sourceRoot = path.join(temp, 'donor');
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(sourceRoot, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const outDir = path.join(temp, 'staging');
  return { sourceRoot, outDir, run: () => extractSource({ sourceRoot, outDir, file: 'Widget.tsx', exportName: 'Widget' }) };
}

test('retains unvisited lazy branches, stylesheet assets, source bytes and notices', async t => {
  const code = 'import "react"; import "./style.css"; export function Widget(){ return <button onClick={() => import("./mod.js")}/>; }';
  const { outDir, run } = fixture(t, {
    'Widget.tsx': code, 'style.css': '@import "skin/base.css";', 'skin/base.css': 'a{background:url("./dot.svg")}b:before{content:"url(missing)"}',
    'skin/dot.svg': '<svg/>', 'mod.ts': 'export default 1;', 'unrelated.ts': 'export default 2;',
    LICENSE: 'donor license', 'skin/NOTICE.txt': 'notice', 'LICENSES/MIT.txt': 'license text',
    'skin/dot.svg.license': 'SPDX-License-Identifier: MIT', 'package.json': '{"dependencies":{"react":"^19.0.0"}}',
  });
  const result = await run();
  assert.deepEqual(result.dependencies, { react: '^19.0.0' });
  assert.deepEqual(result.files.map(i => i.path).sort(), ['Widget.tsx', 'mod.ts', 'skin/base.css', 'skin/dot.svg', 'style.css'].sort());
  assert.deepEqual(result.licenses.map(i => i.path).sort(), ['LICENSE', 'LICENSES/MIT.txt', 'skin/NOTICE.txt', 'skin/dot.svg.license']);
  assert.equal(result.files.find(f => f.path === 'Widget.tsx').sha256, createHash('sha256').update(code).digest('hex'));
  assert.equal(fs.readFileSync(path.join(outDir, 'source/Widget.tsx'), 'utf8'), code);
  assert.deepEqual(result.warnings, []);
});

test('unresolved or escaping resources fail before writing any workspace output', async t => {
  for (const [use, reason] of [
    ['import "@/Button";', /alias/], ['import "./unknown";', /Unresolved/],
    ['import("../outside.tsx");', /escapes/], ['import(window.which);', /Computed dynamic/],
    ['import.meta.glob("./*.tsx");', /glob/], ['import "/asset";', /non-portable/],
  ]) {
    const { run, outDir } = fixture(t, { 'Widget.tsx': use + 'export function Widget(){return <i/>}' });
    await assert.rejects(run, reason);
    assert.equal(fs.existsSync(outDir), false);
  }
});

test('rejects a source symlink to an external tree and aliases shadowing real npm packages', async t => {
  const { sourceRoot, run } = fixture(t, { 'Widget.tsx': 'import "./linked/payload";export function Widget(){return <i/>;}' });
  const external = path.join(path.dirname(sourceRoot), 'elsewhere');
  fs.mkdirSync(external);
  fs.writeFileSync(path.join(external, 'payload.ts'), 'export default 0;');
  fs.symlinkSync(external, path.join(sourceRoot, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(run, /Symlink escapes/);
  const shadowed = fixture(t, {
    'Widget.tsx': 'import "react/sub";export function Widget(){return <i/>;}',
    'tsconfig.app.json': '{"compilerOptions":{"paths":{"react/*":["src/sub/*"]}}}',
    'package.json': '{"dependencies":{"react":"^19.0.0"}}',
  });
  await assert.rejects(shadowed.run, /tsconfig alias/);
});
