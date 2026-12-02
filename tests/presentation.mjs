import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// Without a URL this exercises the checked-in production site at the same base path
// as GitHub Pages. With a URL it checks the deployed copy, including binary assets.
const repo = fileURLToPath(new URL('../', import.meta.url));
const supplied = process.argv.find((arg) => /^https?:\/\//.test(arg));
const onlySource = process.argv.includes('--source-only');
const server = supplied
  ? null
  : await preview({
      root: repo,
      configFile: false,
      base: '/actlift/',
      build: { outDir: 'site' },
      preview: { host: '127.0.0.1', port: 0 },
      logLevel: 'error',
    });
const home = supplied || server.resolvedUrls.local[0];
const captureDir = process.env.ACTLIFT_VISUAL_OUTPUT;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.ACTLIFT_CHROMIUM_EXECUTABLE_PATH });
  if (captureDir) await mkdir(captureDir, { recursive: true });
  for (const size of [
    { width: 1440, height: 960 },
    { width: 390, height: 844 },
  ]) {
    const ctx = await browser.newContext({ viewport: size, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(res.status() + ' ' + res.url());
    });
    const source = new URL('source/', home).href;
    assert.ok((await page.goto(source)).ok());
    await page.locator('#integrity').getByText('已在浏览器核对 SHA-256').waitFor();
    const files = await page.locator('.node').evaluateAll((nodes) => nodes.map((n) => n.dataset.file));
    assert.deepEqual(
      new Set(files),
      new Set(['src/QueueBoard.tsx', 'src/MoveButton.tsx', 'src/order.ts', 'src/queue.css']),
    );
    for (const file of files) {
      await page.locator('.node[data-file="' + file + '"]').click();
      await page.waitForFunction((file) => document.getElementById('active-file').textContent === file, file);
      await page.locator('#integrity').getByText('已在浏览器核对 SHA-256').waitFor();
    }
    await page.locator('#undo').click();
    assert.equal(
      (await page.locator('.line.marked').innerText()).replace(/^\d+\s*/, '').trim(),
      'onOrder(previous);',
    );
    await page.locator('#lang').click();
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    await page.locator('#integrity').getByText('SHA-256 verified in this browser').waitFor();
    if (captureDir) await page.screenshot({ path: path.join(captureDir, 'source-' + size.width + '.png') });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (!onlySource) {
      const runs = await (await page.request.get(new URL('evidence/last-run.json', home).href)).json();
      assert.equal(runs.runs.length, 4);
      for (const run of runs.runs) {
        const data = await (await page.request.get(new URL('evidence/' + run.report, home).href)).body();
        assert.equal(hash(data), run.sha256);
        const record = JSON.parse(data);
        assert.equal(record.passed, run.outcome === 'matched');
        assert.deepEqual(
          record.cases.map((c) => c.name),
          run.variants,
        );
      }
      await page.goto(home);
      await page.locator('#trace[data-step="2"]').waitFor();
      const negative = await (
        await page.request.get(new URL('evidence/queue-negative.json', home).href)
      ).json();
      const editorial = negative.cases.find((item) => item.name === 'editorial');
      for (const [i, step] of editorial.donor.steps.entries()) {
        await page.locator('#trace-steps button').nth(i).click();
        const sides = page.locator('#trace-reading .trace-side');
        const expected = [step, editorial.capsule.steps[i]];
        for (const [side, snapshot] of expected.entries()) {
          assert.deepEqual(
            await sides.nth(side).locator('.queue-list span').allTextContents(),
            snapshot.state.titles,
          );
          const event = snapshot.events.at(-1);
          assert.equal(
            await sides.nth(side).locator('code').textContent(),
            event.name + '(' + event.args.map((arg) => JSON.stringify(arg)).join(',') + ')',
          );
        }
      }
      await page.locator('#trace-steps button').last().press('Home');
      assert.equal(await page.locator('#trace').getAttribute('data-step'), '1');
      await page.locator('#trace-play').click();
      await page.waitForFunction(() => document.getElementById('trace').dataset.step === '2');
      await page.locator('#trace-play').click();
      assert.equal(await page.locator('#trace-play').getAttribute('aria-pressed'), 'false');
      const media = await (await page.request.get(new URL('media/queue-run.json', home).href)).json();
      for (const [name, entry] of Object.entries(media.files)) {
        const resource = await page.request.get(new URL('media/' + name, home).href);
        assert.ok(resource.ok());
        const bytes = await resource.body();
        assert.equal(bytes.length, entry.bytes);
        assert.equal(hash(bytes), entry.sha256);
      }
      const video = page.locator('video').first();
      await video.evaluate(async (el) => {
        el.muted = true;
        await el.play();
        await new Promise((resolve, reject) => {
          if (el.currentTime > 0) return resolve();
          const timeout = setTimeout(() => reject(new Error('Video time did not advance')), 6000);
          el.addEventListener(
            'timeupdate',
            () => {
              clearTimeout(timeout);
              resolve();
            },
            { once: true },
          );
        });
        el.pause();
      });
      assert.ok(
        await video.evaluate((el) => Number.isFinite(el.duration) && el.videoWidth >= 640 && el.duration > 5),
      );
    }
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(size.width + '×' + size.height + ' presentation passed at ' + home);
  }
} finally {
  await browser?.close();
  await server?.close();
}
