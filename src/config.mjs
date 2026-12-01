import { readFile, mkdir, writeFile, rename, rm, realpath } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export async function json(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (err) { throw new Error('Cannot read JSON ' + file + ': ' + err.message); }
}

export async function saveJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    await rename(temp, file);
  } finally { await rm(temp, { force: true }); }
}

export function under(root, target) {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export async function readConfig(filename) {
  const c = await json(filename);
  const sourceRoot = await realpath(path.resolve(path.dirname(filename), c.sourceRoot || '.'));
  if (!c.entry || !c.root || typeof c.root !== 'string') throw new Error('entry and root are required');
  const entry = await realpath(path.resolve(sourceRoot, c.entry));
  if (!under(sourceRoot, entry)) throw new Error('entry must be inside sourceRoot');
  if (!Array.isArray(c.variants) || !c.variants.length) throw new Error('At least one input variant is required');
  if (!Array.isArray(c.observations) || !c.observations.length) throw new Error('At least one DOM observation is required');
  const unique = (items, label) => {
    if (items.some(x => typeof x !== 'string' || !x) || new Set(items).size !== items.length)
      throw new Error(label + ' must have unique, nonempty names');
  };
  unique(c.variants.map(v => v.name), 'variants');
  unique(c.observations.map(o => o.name), 'observations');
  unique(c.callbacks || [], 'callbacks');
  if (Object.entries(c.persist || {}).some(([key,value]) => !(c.callbacks || []).includes(key) || typeof value !== 'string' || !value))
    throw new Error('persist maps a declared callback to a nonempty localStorage key');
  if (Object.values(c.restore || {}).some(value => !Object.values(c.persist || {}).includes(value)))
    throw new Error('restore must refer to a declared persisted storage key');
  for (const v of c.variants) {
    if (!v.props || typeof v.props !== 'object' || Array.isArray(v.props))
      throw new Error('Expected an object for props in ' + v.name);
    if (Object.keys(v.props).some(key => (c.callbacks || []).includes(key)))
      throw new Error('A callback also appears in JSON props in ' + v.name);
    for (const key of Object.keys(v.expect || {}))
      if (!c.observations.some(o => o.name === key)) throw new Error('Unknown expected observation: ' + key);
  }
  if (c.targeting && !['identity','position'].includes(c.targeting)) throw new Error('targeting must be identity or position');
  return { ...c, sourceRoot, callbacks: c.callbacks || [], capsuleRoot: c.capsuleRoot || c.root, entry: path.relative(sourceRoot, entry).split(path.sep).join('/') };
}
