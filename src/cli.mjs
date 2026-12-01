#!/usr/bin/env node
import path from 'node:path';
import { parseArgs } from 'node:util';
import { capture } from './browser.mjs';
import { emitCapsule } from './capsule.mjs';
import { startDonor } from './server.mjs';
import { verify } from './verify.mjs';
import { json, readConfig, saveJson } from './config.mjs';

const help = `ActLift — extract an observed React interaction into editable source
  actlift record CONFIG [--actions actions.json] --out trace.json
  actlift extract CONFIG --trace trace.json --out NEW_DIR [--ai --provider http|codex --intent "..."]
  actlift verify CONFIG --trace trace.json --capsule DIR --out report.json
Recording without --actions opens a browser. Press Enter in this terminal to finish.
Before verifying, run npm install in the extracted directory.`;

async function main() {
  const {values, positionals} = parseArgs({ allowPositionals:true, options:{
    actions:{type:'string'}, trace:{type:'string'}, out:{type:'string'}, capsule:{type:'string'},
    ai:{type:'boolean'}, intent:{type:'string'}, provider:{type:'string'}, help:{type:'boolean',short:'h'}
  }});
  if (values.help || !positionals.length) { console.log(help); return; }
  const [cmd,file] = positionals;
  if (!['record','extract','verify'].includes(cmd) || !file || !values.out)
    throw new Error(help);
  const c = await readConfig(path.resolve(file));
  if (cmd === 'record') {
    const actions = values.actions ? await json(values.actions) : undefined;
    const server = await startDonor(c);
    try {
      if (!actions) console.log('Record the feature in Chromium. Return here and press Enter when finished.');
      const trace = await capture({url:server.url,root:c.root,actions,targeting:c.targeting || 'identity',headless:!!actions});
      if (!trace.actions?.length) throw new Error('No user actions recorded in the selected root.');
      await saveJson(values.out,trace);
      console.log('Recorded ' + trace.actions.length + ' actions → ' + path.resolve(values.out));
    } finally { await server.close(); }
    return;
  }
  if (!values.trace) throw new Error('--trace is required');
  const trace = await json(values.trace);
  if (trace.version !== 1 || !trace.actions?.length || trace.root !== c.root)
    throw new Error('Trace version, actions or recorded root does not match this configuration');
  if (cmd === 'extract') {
    const result = await emitCapsule(c,trace,values.out,values);
    console.log(result.boundary.file + '#' + result.boundary.exportName + ' → ' + path.resolve(values.out));
    for (const warning of result.warnings) console.warn('Warning: ' + warning);
    return;
  }
  if (!values.capsule) throw new Error('--capsule is required');
  const report = await verify(c,trace,values.capsule);
  await saveJson(values.out,report);
  for (const item of report.cases) console.log((item.passed ? 'PASS ' : 'FAIL ') + item.name);
  console.log('Report → ' + path.resolve(values.out));
  if (!report.passed) process.exitCode = 1;
}
main().catch(err => {console.error(err.message); process.exitCode=1;});
