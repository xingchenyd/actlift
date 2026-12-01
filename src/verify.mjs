import { readFile, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isDeepStrictEqual as equal } from 'node:util';
import path from 'node:path';
import { runCase } from './browser.mjs';
import { startDonor, serveBuiltCapsule } from './server.mjs';
import { json, under } from './config.mjs';

const exec = promisify(execFile);

export function assess(variant, reference, target) {
  const differences = [];
  const check = (label, expected, actual) => {
    if (!equal(expected, actual)) differences.push({ field: label, expected, actual });
  };
  if (reference.error || target.error)
    return { passed: false, differences: [{field:'execution', donor:reference.error, capsule:target.error}] };
  for (const field of ['before','after','beforeEvents','events','beforeStorage','storage'])
    check(field, reference[field], target[field]);
  for (const [index, item] of (reference.steps || []).entries()) {
    const other = target.steps?.[index];
    if (!other) { differences.push({field:'steps.' + (index+1), reason:'Missing step'}); continue; }
    for (const field of ['state','events','storage'])
      check('step.' + (index+1) + '.' + field, item[field], other[field]);
  }
  for (const [field, value] of Object.entries(variant.expect || {}))
    check('donor.after.' + field, value, reference.after[field]);
  if (variant.expectEvents) check('donor.events', variant.expectEvents, reference.events);
  for (const [key, value] of Object.entries(variant.expectStorage || {}))
    check('donor.storage.' + key, value, reference.storage?.[key]);
  if (!Object.keys(variant.expect || {}).length && !variant.expectEvents?.length && !Object.keys(variant.expectStorage || {}).length)
    differences.push({ field:'contract', reason:'Provide a concrete expected DOM result, callback or storage result for this variant.' });
  const intermediateChange = (reference.steps || []).some(s=>!equal(s.state,reference.before));
  if (!intermediateChange && equal(reference.before,reference.after) && equal(reference.beforeEvents,reference.events) &&
      equal(reference.beforeStorage,reference.storage))
    differences.push({field:'witness', reason:'Donor showed no observable change. Select an observation or a callback that witnesses this interaction.'});
  return { passed: differences.length === 0, differences };
}

async function collect(start, c, trace, root) {
  const server = await start();
  const results = [];
  try {
    for (const v of c.variants) {
      const url = new URL(server.url);
      url.searchParams.set('case', v.name);
      try {
        results.push(await runCase({url:url.href, root, actions:trace.actions,
          observations:c.observations, storageKeys:Object.values(c.persist || {}), timeoutMs:c.timeoutMs || 6000}));
      } catch (err) { results.push({error:err.message}); }
    }
  } finally { await server.close(); }
  return results;
}

export async function verify(c, trace, capsule) {
  capsule = await realpath(capsule);
  const manifest = await json(path.join(capsule,'actlift.manifest.json'));
  const drift = [];
  for (const {path:file,sha256} of manifest.files) {
    for (const [side, base] of [['donor',c.sourceRoot],['capsule',path.join(capsule,'source')]]) {
      const f = path.resolve(base,file);
      if (!under(base,f)) throw new Error('Invalid manifest path: ' + file);
      let digest;
      try { digest = createHash('sha256').update(await readFile(f)).digest('hex'); }
      catch { digest = null; }
      if (digest !== sha256) drift.push({side,file});
    }
  }
  let bin;
  try { bin = await realpath(path.join(capsule,'node_modules/vite/bin/vite.js')); }
  catch { throw new Error('Install standalone dependencies first: npm install --prefix "' + capsule + '"'); }
  if (!under(capsule,bin)) throw new Error('Independent verification requires Vite installed inside the capsule.');
  await exec(process.execPath,[bin,'build'],{ cwd:capsule, timeout:120000, maxBuffer:2_000_000 });
  // Stop the donor before booting the built capsule. Each variant gets a clean browser context.
  const refs = await collect(() => startDonor(c), c, trace, c.root);
  const outs = await collect(() => serveBuiltCapsule(capsule), c, trace, c.capsuleRoot);
  const cases = c.variants.map((variant,i) => ({
    name: variant.name, ...assess(variant,refs[i],outs[i]), donor:refs[i], capsule:outs[i]
  }));
  return {format:1, passed:cases.every(v=>v.passed), scope:'observed-behavior-contracts', isolatedBuild:true, donorStoppedDuringCapsule:true,
    independentInputs:new Set(c.variants.map(v=>JSON.stringify(v.props))).size,
    distinctDonorOutcomes:new Set(refs.map(x=>JSON.stringify([x.after,x.events,x.storage]))).size,
    sourceDrift:drift, warnings:manifest.warnings, cases};
}
