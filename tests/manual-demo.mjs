import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture } from '../src/browser.mjs';
import { json, readConfig, saveJson } from '../src/config.mjs';
import { startDonor } from '../src/server.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const configPath = path.join(project, 'examples/queue/actlift.json');
const config = await readConfig(configPath);
const work = await mkdtemp(path.join(tmpdir(), 'actlift-dom-capture-'));
const capsule = path.join(work, 'capsule');
const tracePath = path.join(work, 'trace.json');
const reportPath = path.join(work, 'report.json');

function cli(...args) {
  execFileSync(process.execPath, [path.join(project, 'src/cli.mjs'), ...args], { stdio: 'inherit' });
}

async function recordFromDom() {
  const server = await startDonor(config);
  try {
    return await capture({
      url: server.url, root: config.root, targeting: 'position', actions: undefined, headless: true,
      // Playwright drives trusted browser input. Only the recorder chooses replay selectors.
      onReady: async ({ page }) => {
        const feature = page.locator(config.root);
        const cards = feature.getByRole('listitem');
        const titles = feature.locator('.card-title');
        assert.deepEqual(await titles.allTextContents(), ['Layout', 'Copy', 'Proof']);
        await cards.nth(0).dragTo(cards.nth(1));
        assert.deepEqual(await titles.allTextContents(), ['Copy', 'Layout', 'Proof']);
        await feature.getByRole('button', { name: 'Undo' }).click();
        assert.deepEqual(await titles.allTextContents(), ['Layout', 'Copy', 'Proof']);
        await cards.first().getByRole('button').click();
        assert.deepEqual(await titles.allTextContents(), ['Copy', 'Layout', 'Proof']);
        await page.reload();
        await titles.first().waitFor();
        assert.deepEqual(await titles.allTextContents(), ['Copy', 'Layout', 'Proof']);
      },
    });
  } finally { await server.close(); }
}

try {
  const trace = await recordFromDom();
  assert.equal(trace.targeting, 'position');
  assert.deepEqual(trace.actions.map(action => action.type), ['drag', 'click', 'click', 'reload']);
  assert.notEqual(trace.actions[0].selector, trace.actions[0].to);
  for (const action of trace.actions.filter(action => action.type !== 'reload')) {
    for (const selector of [action.selector, ...(action.to ? [action.to] : [])]) {
      assert.match(selector, /^:scope > /);
      assert.doesNotMatch(selector, /Layout|Copy|Proof|aria-label|data-id/);
    }
  }
  await saveJson(tracePath, trace);
  cli('extract', configPath, '--trace', tracePath, '--out', capsule);
  const manifest = await json(path.join(capsule, 'actlift.manifest.json'));
  assert.equal(manifest.boundary.method, 'observed');
  assert.equal(manifest.boundary.file, 'src/QueueBoard.tsx');

  const args = ['install', '--prefer-offline', '--no-audit', '--no-fund'];
  const options = { cwd: capsule, stdio: 'inherit', windowsHide: true };
  if (process.env.npm_execpath) execFileSync(process.execPath, [process.env.npm_execpath, ...args], options);
  else if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/c', 'npm.cmd', ...args], options);
  else execFileSync('npm', args, options);
  cli('verify', configPath, '--trace', tracePath, '--capsule', capsule, '--out', reportPath);
  const report = await json(reportPath);
  assert.ok(report.passed && report.isolatedBuild && report.donorStoppedDuringCapsule);
  assert.equal(report.independentInputs, 2);
  assert.equal(report.distinctDonorOutcomes, 2);
  assert.deepEqual(report.sourceDrift, []);
  assert.deepEqual(report.cases.map(item => item.name), ['editorial', 'new-host']);
  for (const [index, item] of report.cases.entries()) {
    const variant = config.variants[index];
    assert.ok(item.passed);
    for (const side of [item.donor, item.capsule]) {
      assert.deepEqual(side.steps.map(step => step.type), ['drag', 'click', 'click', 'reload']);
      assert.deepEqual(side.after, variant.expect);
      assert.deepEqual(side.events, variant.expectEvents);
      assert.deepEqual(side.storage, variant.expectStorage);
    }
  }
  const destination = path.join(project, 'artifacts/manual');
  await saveJson(path.join(destination, 'trace.json'), trace);
  await saveJson(path.join(destination, 'report.json'), {
    ...report,
    recording: { mode: 'DOM events', driver: 'Programmatic Playwright input in headless Chromium', suppliedActionList: false },
  });
  console.log('Verified DOM-generated drag, undo, move and reload on two datasets. Evidence: ' + destination);
} finally { await rm(work, { recursive: true, force: true }); }
