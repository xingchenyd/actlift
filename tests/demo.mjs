import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { json } from '../src/config.mjs';

const project = fileURLToPath(new URL('../',import.meta.url));
const demo = path.join(project,'examples','queue');
const artifacts = path.join(project,'artifacts');
await mkdir(artifacts,{recursive:true});
const work = await mkdtemp(path.join(artifacts,'queue-'));
const config = path.join(demo,'actlift.json');
const trace = path.join(work,'trace.json');
const capsule = path.join(work,'capsule');
const positive = path.join(work,'verified.json');
const negative = path.join(work,'negative.json');

function cli(...args) {
  execFileSync(process.execPath,[path.join(project,'src/cli.mjs'),...args],{stdio:'inherit'});
}
cli('record',config,'--actions',path.join(demo,'actions.json'),'--out',trace);
cli('extract',config,'--trace',trace,'--out',capsule);
const manifest = await json(path.join(capsule,'actlift.manifest.json'));
assert.equal(manifest.boundary.method,'observed');
assert.equal(manifest.boundary.file,'src/QueueBoard.tsx');
assert.deepEqual(manifest.files.map(x=>x.path).sort(),['src/MoveButton.tsx','src/QueueBoard.tsx','src/order.ts','src/queue.css'].sort());
const install = ['install','--prefer-offline','--no-audit','--no-fund'];
if (process.env.npm_execpath) execFileSync(process.execPath,[process.env.npm_execpath,...install],{cwd:capsule,stdio:'inherit'});
else if (process.platform==='win32') execFileSync('cmd.exe',['/d','/c','npm.cmd',...install],{cwd:capsule,stdio:'inherit'});
else execFileSync('npm',install,{cwd:capsule,stdio:'inherit'});
const verify = report => cli('verify',config,'--trace',trace,'--capsule',capsule,'--out',report);
verify(positive);
assert.equal((await json(positive)).distinctDonorOutcomes,2);

// Corrupt only the callback fired by Undo. The next move writes correct data again,
// so final DOM and final storage can still match. The callback history must catch it.
const feature = path.join(capsule,'source','src','QueueBoard.tsx');
const original = await readFile(feature,'utf8');
assert.ok(original.includes('onOrder(previous);'));
try {
  await writeFile(feature,original.replace('onOrder(previous);','onOrder([]);'));
  assert.throws(()=>verify(negative),err=>err.status===1);
  const failed = await json(negative);
  assert.ok(failed.cases.every(item => !item.passed && item.differences.some(d=>d.field==='events')));
  for (const item of failed.cases) {
    assert.deepEqual(item.donor.after,item.capsule.after);
    assert.deepEqual(item.donor.storage,item.capsule.storage);
  }
} finally { await writeFile(feature,original); }
verify(positive);
console.log('Verified capsule and both reports: '+work);
