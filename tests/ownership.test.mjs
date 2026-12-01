import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { ownerPlugin, candidates } from '../src/ownership.mjs';

test('ownership labels nested native nodes and preserves same-module export ambiguity', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'actlift-owner-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'Views.tsx');
  const code = [
    'const First = (p: {}) => <div title={<em/>} {...p}><span/><Widget /></div>;',
    'export { First as Left };',
    'export default function Right() { return <button/>; }',
    'export const CONSTANT = 24;',
  ].join('\n');
  fs.writeFileSync(file, code);
  const transformed = ownerPlugin(root).transform(code, file);
  assert.equal(transformed.code.match(/data-actlift-file/g).length, 4);
  assert.match(transformed.code, /<em data-actlift-file=.*?\}\s*\/>\} \{\.\.\.p\} data-actlift-file/);
  assert.doesNotMatch(transformed.code, /<Widget data-actlift/);
  assert.equal(ts.transpileModule(transformed.code, { fileName: file, reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX } }).diagnostics.length, 0);
  const choices = candidates(root, { 'Views.tsx': 4 });
  assert.deepEqual(new Set(choices.map(x => x.exportName)), new Set(['Left', 'default']));
  assert.ok(choices.every(x => x.ambiguous && x.score === 4));
  assert.equal(ownerPlugin(root).transform(code, file + '?raw'), null);
  assert.throws(() => candidates(root, { '../outside.tsx': 4 }), /source root/);
});
