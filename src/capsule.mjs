import { access, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractSource } from './extract.mjs';
import { candidates } from './ownership.mjs';
import { json, saveJson } from './config.mjs';
import { advise } from './advisor.mjs';

const toolPackage = fileURLToPath(new URL('../package.json', import.meta.url));

export async function chooseBoundary(config, trace, options = {}) {
  const list = await candidates(config.sourceRoot, trace.evidence);
  if (config.boundary) return { ...config.boundary, method: 'configured', candidates: list };
  if (!list.length) throw new Error('No exported component found in trace. Specify boundary.file and boundary.exportName.');
  if (options.ai) {
    const evidence = list.map(({ file, exportName, score }) => ({ file, exportName, score }));
    const choice = await advise({ intent: options.intent || '', candidates: evidence,
      actionTypes: trace.actions.map(a => a.type) }, options.provider);
    const match = list.find(x => x.file === choice.file && x.exportName === choice.exportName);
    if (!match) throw new Error('Model selected an unobserved boundary');
    if (match.ambiguous) throw new Error('Model suggested ' + match.file + '#' + match.exportName + '. File-level evidence cannot identify this export. Set boundary explicitly to confirm.');
    return { file: match.file, exportName: match.exportName, method: 'model', model:choice.model, reason: String(choice.reason || ''), candidates: list };
  }
  if (list[0].ambiguous || (list[1] && list[0].score === list[1].score))
    throw new Error('Ambiguous boundary. Set boundary in the config or use --ai. Candidates: ' + list.map(x => x.file + '#' + x.exportName).join(', '));
  return { file: list[0].file, exportName: list[0].exportName, method: 'observed', candidates: list };
}

export async function emitCapsule(config, trace, dest, options) {
  dest = path.resolve(dest);
  try { await access(dest); throw new Error('Output already exists: ' + dest); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  const boundary = await chooseBoundary(config, trace, options);
  await mkdir(path.dirname(dest), { recursive: true });
  const staging = await mkdtemp(path.join(path.dirname(dest), '.actlift-build-'));
  try {
    const result = await extractSource({ sourceRoot: config.sourceRoot, ...boundary, outDir: staging });
    const own = await json(toolPackage);
    const donor = await json(path.join(config.sourceRoot, 'package.json'));
    const donorDeps = { ...donor.devDependencies, ...donor.dependencies };
    const deps = { ...result.dependencies };
    for (const id of ['react','react-dom']) deps[id] ??= donorDeps[id] || own.dependencies[id];
    const packageName = String(config.name || 'feature').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0,80) || 'feature';
    const pkg = { name: 'actlift-' + packageName, private: true, version: '0.1.0', type: 'module',
      scripts: { dev: 'vite --host 127.0.0.1', build: 'vite build', preview: 'vite preview --host 127.0.0.1' },
      dependencies: deps, devDependencies: { vite: own.dependencies.vite } };
    await saveJson(path.join(staging, 'package.json'), pkg);
    await writeFile(path.join(staging, 'vite.config.mjs'), "export default { base: './' };\n");
    await saveJson(path.join(staging, 'inputs.json'), config.variants.map(({ name, props }) => ({ name, props })));
    const contract = { callbacks: config.callbacks, persist: config.persist || {}, restore: config.restore || {} };
    await saveJson(path.join(staging, 'host-contract.json'), contract);
    const host = [
      "import React from 'react';",
      "import { createRoot } from 'react-dom/client';",
      'import * as source from ' + JSON.stringify('./source/' + boundary.file.replaceAll('\\', '/')) + ';',
      "import variants from './inputs.json';", "import contract from './host-contract.json';",
      'const Feature = source[' + JSON.stringify(boundary.exportName) + '];',
      "const key = new URLSearchParams(location.search).get('case');",
      'const selected = variants.find(v => v.name === key) || variants[0];',
      'window.__ACTLIFT_EVENTS__ = [];',
      'const physicalKeys = Object.fromEntries(Object.values(contract.persist).map(key => [key, ' +
        JSON.stringify('actlift:'+packageName+':') + ' + encodeURIComponent(selected.name) + ":" + key]));',
      'window.__ACTLIFT_STORAGE_KEYS__ = physicalKeys;',
      'const props = { ...selected.props };',
      'for (const [prop, storageKey] of Object.entries(contract.restore)) {',
      '  const stored = localStorage.getItem(physicalKeys[storageKey]);',
      '  if (stored !== null) props[prop] = JSON.parse(stored);',
      '}',
      'const callbacks = Object.fromEntries(contract.callbacks.map(name => [name, (...args) => {',
      '  window.__ACTLIFT_EVENTS__.push({name, args: structuredClone(args)});',
      '  if (Object.hasOwn(contract.persist, name)) localStorage.setItem(physicalKeys[contract.persist[name]], JSON.stringify(args[0]));',
      '}]));',
      "createRoot(document.getElementById('root')).render(<div data-actlift-host><Feature {...props} {...callbacks} /></div>);",
      ''
    ].join('\n');
    await writeFile(path.join(staging, 'host.jsx'), host);
    await writeFile(path.join(staging, 'index.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ActLift capsule</title></head><body><div id="root"></div><script type="module" src="/host.jsx"></script></body></html>\n');
    await saveJson(path.join(staging, 'trace.json'), trace);
    const manifest = { format: 1, boundary, ...result, contract, sourcePackage: donor.name, sourceVersion: donor.version || null };
    await saveJson(path.join(staging, 'actlift.manifest.json'), manifest);
    await writeFile(path.join(staging,'README.md'), '# Extracted feature\n\nRun `npm install` and `npm run dev` from this directory. Edit `inputs.json` for new input data, or embed the selected export from `source/` in your own React application. The generated `host.jsx` shows how to supply props, receive callbacks and persist their first arguments.\n\nSee `actlift.manifest.json` for the selected export, candidate evidence, dependency inventory, source hashes, warnings and notices. See `trace.json` for recorded browser inputs. The verification report is created separately with the ActLift CLI.\n');
    await rename(staging, dest);
    return manifest;
  } catch (err) { await rm(staging, { recursive:true, force:true }); throw err; }
}
