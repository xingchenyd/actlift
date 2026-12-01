import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const example = path.join(project, 'examples', 'upstream');
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function npmInstall(cwd) {
  const args = ['install', '--prefer-offline', '--no-audit', '--no-fund'];
  const options = { cwd, stdio: 'inherit' };
  if (process.env.npm_execpath) {
    execFileSync(process.execPath, [process.env.npm_execpath, ...args], options);
  } else if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/d', '/c', 'npm.cmd', ...args], options);
  } else {
    execFileSync('npm', args, options);
  }
}

function runCli(...args) {
  execFileSync(process.execPath, [path.join(project, 'src/cli.mjs'), ...args], { stdio: 'inherit' });
}

async function download(repo, commit, name) {
  const raw = `https://raw.githubusercontent.com${repo}/${commit}/${name}`;
  const mirror = `https://cdn.jsdelivr.net/gh${repo}@${commit}/${name}`;
  const failures = [];
  for (const url of [raw, mirror, raw]) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      failures.push(error);
    }
  }
  throw new AggregateError(failures, `Unable to retrieve pinned upstream source: ${name}`);
}

async function prepare(donor, pin) {
  const versions = (await readJson(path.join(project, 'package.json'))).dependencies;
  const packageInfo = {
    name: 'actlift-react-colorful-test-host', private: true, version: '1.0.0', type: 'module',
    scripts: { dev: 'vite', build: 'vite build' },
    dependencies: { react: versions.react, 'react-dom': versions['react-dom'] },
    devDependencies: { vite: versions.vite },
  };
  await mkdir(donor);
  const repo = new URL(pin.repository).pathname;
  await Promise.all(Object.entries(pin.files).map(async ([name, expected]) => {
    const bytes = await download(repo, pin.commit, name);
    assert.equal(sha256(bytes), expected, `Upstream file changed: ${name}`);
    const target = path.join(donor, name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }));
  await writeFile(path.join(donor, 'package.json'), JSON.stringify(packageInfo, null, 2));
  await writeFile(path.join(donor, 'index.html'),
    '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n');
  await copyFile(path.join(example, 'donor-main.tsx'), path.join(donor, 'src/main.tsx'));
  await copyFile(path.join(example, 'contract.json'), path.join(donor, 'contract.json'));
  npmInstall(donor);
}

async function checkCapsuleFiles(capsule, pin) {
  const manifest = await readJson(path.join(capsule, 'actlift.manifest.json'));
  const records = [...manifest.files, ...manifest.licenses];
  const expected = Object.keys(pin.files).filter(name => name !== 'src/utils/clamp.ts').sort();
  assert.deepEqual(records.map(file => file.path).sort(), expected, 'Unexpected extracted file set');
  for (const record of records) {
    const bytes = await readFile(path.join(capsule, 'source', record.path));
    assert.equal(sha256(bytes), pin.files[record.path], record.path);
    assert.equal(record.sha256, pin.files[record.path], record.path);
  }
  for (const omitted of ['src/utils/clamp.ts', 'src/main.tsx']) {
    await assert.rejects(readFile(path.join(capsule, 'source', omitted)), { code: 'ENOENT' });
  }
}

async function checkDisconnectedCallback(config, trace, capsule, out) {
  const file = path.join(capsule, 'host-contract.json');
  const original = await readFile(file);
  const broken = { ...JSON.parse(original), callbacks: [] };
  try {
    await writeFile(file, JSON.stringify(broken));
    assert.throws(
      () => runCli('verify', config, '--trace', trace, '--capsule', capsule, '--out', out),
      error => error.status === 1,
      'Verification accepted a host with onChange disconnected',
    );
    const result = await readJson(out);
    assert.equal(result.passed, false);
    assert.deepEqual(result.sourceDrift, []);
    assert.equal(result.cases.length, 2);
    for (const item of result.cases) {
      assert.deepEqual(item.capsule.after, item.donor.after);
      assert.deepEqual(item.capsule.events, []);
      assert.deepEqual(item.differences.map(difference => difference.field), ['events', 'step.1.events']);
    }
  } finally {
    await writeFile(file, original);
    execFileSync(process.execPath, [path.join(capsule, 'node_modules/vite/bin/vite.js'), 'build'], {
      cwd: capsule, stdio: 'inherit',
    });
  }
}

const args = process.argv.slice(2);
assert.ok(!args.length || (args.length === 1 && args[0] === '--prepare-only'), 'Usage: node tests/upstream.mjs [--prepare-only]');
const run = await mkdtemp(path.join(tmpdir(), 'actlift-upstream-'));
const donor = path.join(run, 'donor');
const capsule = path.join(run, 'capsule');
const trace = path.join(run, 'trace.json');
const report = path.join(run, 'report.json');
const config = path.join(donor, 'contract.json');
const pin = await readJson(path.join(example, 'upstream.json'));
console.log(`External acceptance work directory: ${run}`);
await prepare(donor, pin);

if (!args.includes('--prepare-only')) {
  runCli('record', config, '--actions', path.join(example, 'actions.json'), '--out', trace);
  runCli('extract', config, '--trace', trace, '--out', capsule);
  await checkCapsuleFiles(capsule, pin);
  npmInstall(capsule);
  runCli('verify', config, '--trace', trace, '--capsule', capsule, '--out', report);
  const result = await readJson(report);
  assert.ok(result.passed && result.isolatedBuild && result.donorStoppedDuringCapsule);
  assert.equal(result.independentInputs, 2);
  assert.equal(result.distinctDonorOutcomes, 2);
  assert.deepEqual(result.sourceDrift, []);
  const initialValues = { rgb: '112233', rgba: '#12345678' };
  for (const item of result.cases) {
    assert.equal(item.donor.before.display, initialValues[item.name]);
    assert.equal(item.capsule.before.display, initialValues[item.name]);
  }
  const negative = path.join(run, 'disconnected-callback.json');
  console.log('Negative control: the next two cases should fail on the host callback alone.');
  await checkDisconnectedCallback(config, trace, capsule, negative);
  const evidence = path.join(project, 'artifacts', 'upstream');
  await mkdir(evidence, { recursive: true });
  await copyFile(trace, path.join(evidence, 'trace.json'));
  await copyFile(report, path.join(evidence, 'report.json'));
  await copyFile(negative, path.join(evidence, 'disconnected-callback.json'));
  await copyFile(path.join(capsule, 'actlift.manifest.json'), path.join(evidence, 'actlift.manifest.json'));
  console.log(`External report: ${report}\nWorking-copy evidence: ${evidence}`);
}
