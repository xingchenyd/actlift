import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { emitCapsule } from '../src/capsule.mjs';
import { json, readConfig } from '../src/config.mjs';
import { startDonor, serveBuiltCapsule } from '../src/server.mjs';
import { verify } from '../src/verify.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const viewport = { width: 1080, height: 720 };
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const ffprobe = process.env.FFPROBE || 'ffprobe';
const invoke = (bin, args, cwd) => execFileSync(bin, args, { cwd, windowsHide: true, encoding: 'utf8' });
const videoStream = (file) =>
  JSON.parse(
    invoke(ffprobe, [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      file,
    ]),
  );

function install(cwd) {
  const args = ['install', '--prefer-offline', '--no-audit', '--no-fund'];
  if (process.env.npm_execpath) invoke(process.execPath, [process.env.npm_execpath, ...args], cwd);
  else if (process.platform === 'win32') invoke('cmd.exe', ['/d', '/c', 'npm.cmd', ...args], cwd);
  else invoke('npm', args, cwd);
}

function observerHtml(mark) {
  const pane = (id, title, translation) =>
    '<section class="pane" id="' +
    id +
    '"><header><b>' +
    title +
    '</b><span>' +
    translation +
    '</span></header><iframe name="' +
    id +
    '" title="' +
    title +
    '"></iframe><div class="event"><div class="event-label">onOrder <span>· latest / 最近</span></div><output>—</output></div></section>';
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;background:#f8f8f3;color:#22261f;font-family:"Segoe UI","Microsoft YaHei","Noto Sans CJK SC",sans-serif}
    main{padding:22px 35px 20px;height:720px;display:flex;flex-direction:column;gap:13px}
    .top,.brand,.step,.comparison,.pane header,.verdict,.undo{display:flex;align-items:center}.top,.pane header{justify-content:space-between}
    .brand{gap:9px;font-size:22px;font-weight:750;letter-spacing:-1px}.brand img{width:28px;height:28px}
    .record{font:600 15px/1.2 "Segoe UI",sans-serif;letter-spacing:.35px;color:#46533c}.record i{display:inline-block;width:10px;height:10px;border-radius:100%;background:#bf492d;margin-right:6px}
    h1{font-size:43px;letter-spacing:-1.9px;line-height:1.04;margin:0;font-weight:720}
    .sub{color:#475043;font-size:19px;line-height:1.4;margin:5px 0 0}
    .steps{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}.step{padding:9px 12px;border-top:3px solid #ccd1c5;color:#596151;font-size:17px;gap:8px}.step small{font-size:14px}.step.active{border-color:#cf4c2f;background:#ebeddf;color:#22261f;font-weight:650}
    .comparison{gap:14px;align-items:stretch}.pane{flex:1;min-width:0;background:#fff;border:1px solid #b9c0b2;border-radius:9px;overflow:hidden}
    .pane header{font-size:21px;padding:11px 17px;border-bottom:1px solid #d0d5c9;background:#ebeedf}.pane header span{color:#53614b;font-size:16px}.pane iframe{width:100%;height:212px;border:0;display:block}
    .event{background:#232920;color:#f5f5e5;padding:11px 17px;min-height:83px}.event-label{font:600 17px/1.4 Consolas,"Liberation Mono",monospace;color:#d7e8a9}.event-label span{font:16px/1.4 "Segoe UI","Microsoft YaHei",sans-serif;color:#c2c8ba}
    output{font:600 24px/1.5 Consolas,"Liberation Mono",monospace}.verdict{background:#eeefe7;min-height:78px;border-left:5px solid #929b86;border-radius:4px;padding:11px 17px;justify-content:space-between;gap:16px}
    .verdict.fault{background:#f8e7de;border-color:#ae4027}.verdict b{font-size:22px}.verdict p{margin:3px 0 0;color:#5b584b;font-size:16px}
    .undo{gap:11px;font:600 20px/1.3 Consolas,monospace}.undo .bad{color:#963722}.foot{display:flex;justify-content:space-between;gap:12px;align-items:center;color:#53604b;font-size:15px;margin-top:auto}.foot code{font-size:17px;color:#394134}
  </style><main><div class="top"><div class="brand"><img alt="" src="data:image/svg+xml;base64,${mark}">ActLift</div><span class="record"><i></i>Chromium recording · 浏览器实录</span></div>
  <div><h1>What does Undo send?</h1><p class="sub">撤销时，原应用与独立提取包分别回传什么？</p></div>
  <div class="steps"><div class="step">Drag <small>拖拽</small></div><div class="step">Undo <small>撤销</small></div><div class="step">Move <small>移动</small></div><div class="step">Reload <small>刷新</small></div></div>
  <div class="comparison">${pane('donor', 'Source', '原应用')}${pane('capsule', 'Extracted build', '独立提取包')}</div>
  <div class="verdict"><div><b id="headline">Watching both callbacks</b><p id="caption">等待两个宿主回传排序</p></div><div class="undo"><span id="left"></span><span id="operator"></span><span class="bad" id="right"></span></div></div>
  <div class="foot"><span>Injected into the extracted copy · 提取包内的故障</span><code>onOrder(previous) → onOrder([])</code></div>
  </main></html>`;
}

// This CSS only fits the original component inside the recording window and shows a ring
// on a real input target. The handlers, host storage, callback recorder and data are untouched.
const frameCss = `
  body{margin:0;background:#fff}main>aside{display:none}
  .queue-board{margin:0!important;padding:10px 17px!important;max-width:none!important;background:white!important;border:0!important;border-radius:0!important}
  .queue-board h1{font-size:22px!important}.queue-board ol{margin:7px 0 0!important}.queue-board li{padding:5px 2px!important;font-size:19px!important}
  .queue-board button{font-size:16px!important;padding:2px 12px!important}
  [data-record-target]{outline:3px solid #c84b29!important;outline-offset:-2px;background-color:#f5e8d5!important}
  body{font-family:"Segoe UI",system-ui,sans-serif}
`;

function watchInput(css) {
  if (window === window.top) return;
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
  });
  window.__recordingInput = [];
  for (const type of ['dragstart', 'drop', 'click'])
    addEventListener(
      type,
      (e) => {
        const el = e.target.closest?.('button,li');
        if (!e.isTrusted || !el?.closest('.queue-board')) return;
        window.__recordingInput.push(type);
        el.setAttribute('data-record-target', '');
        setTimeout(() => el.removeAttribute('data-record-target'), 800);
      },
      true,
    );
}

function readLive() {
  return {
    titles: Array.from(document.querySelectorAll('.card-title'), (n) => n.textContent),
    callbacks: structuredClone(window.__ACTLIFT_EVENTS__),
    stored: JSON.parse(
      localStorage.getItem(window.__ACTLIFT_STORAGE_KEYS__?.['review-order'] ?? 'review-order'),
    ),
    inputs: [...window.__recordingInput],
  };
}

function renderObservation({ pair, phase, capturedUndo, equalFinal }) {
  const format = (ids) => (ids == null ? '—' : JSON.stringify(ids).replaceAll(',', ', '));
  ['donor', 'capsule'].forEach((id, i) => {
    document.querySelector('#' + id + ' output').textContent = format(pair[i].callbacks.at(-1)?.args[0]);
  });
  document.querySelectorAll('.step').forEach((el, i) => el.classList.toggle('active', i === phase));
  if (!capturedUndo) return;
  const [left, right] = capturedUndo;
  const matches = JSON.stringify(left) === JSON.stringify(right);
  document.querySelector('.verdict').classList.toggle('fault', !matches);
  document.querySelector('#headline').textContent = matches
    ? 'Undo callbacks match'
    : 'Undo callback mismatch';
  document.querySelector('#caption').textContent = equalFinal
    ? '刷新后列表一致，撤销时的回调仍有差异'
    : '撤销时两个宿主实际收到的值';
  document.querySelector('#left').textContent = format(left);
  document.querySelector('#operator').textContent = matches ? '=' : '≠';
  document.querySelector('#right').textContent = format(right);
}

async function record({ work, donor, built, media, expected }) {
  const mark = (await readFile(path.join(project, 'site/mark.svg'))).toString('base64');
  const server = createServer((req, res) => {
    if (req.url === '/')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(observerHtml(mark));
    else res.writeHead(404).end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.ACTLIFT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROMIUM_EXECUTABLE_PATH,
    });
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      recordVideo: { dir: work, size: viewport },
    });
    await context.addInitScript(watchInput, frameCss);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.evaluate(
      (urls) => document.querySelectorAll('iframe').forEach((frame, i) => (frame.src = urls[i])),
      [donor.url + '?case=editorial', built.url + '?case=editorial'],
    );
    const frames = ['donor', 'capsule'].map((name) => page.frame({ name }));
    await Promise.all(frames.map((fr) => fr.locator('li').first().waitFor()));
    const snapshots = [];
    const initial = ['Layout', 'Copy', 'Proof'];
    const moved = expected.expect.titles;
    let capturedUndo, beforeReload;
    const snapshot = () => Promise.all(frames.map((fr) => fr.evaluate(readLive)));
    async function display(phase, final = false) {
      const pair = await snapshot();
      const visible = pair.map((s, i) => ({
        ...s,
        callbacks: beforeReload ? [...beforeReload[i].callbacks, ...s.callbacks] : s.callbacks,
      }));
      const equalFinal = final && JSON.stringify(pair[0].titles) === JSON.stringify(pair[1].titles);
      await page.evaluate(renderObservation, { pair: visible, phase, capturedUndo, equalFinal });
      return pair;
    }
    const start = performance.now();
    const checkpoint = (name, pair) =>
      snapshots.push({
        name,
        seconds: +((performance.now() - start) / 1000).toFixed(3),
        donor: pair[0],
        capsule: pair[1],
      });
    let pair = await display(-1);
    for (const side of pair) {
      assert.deepEqual(side.titles, initial);
      assert.deepEqual(side.callbacks, []);
    }
    checkpoint('ready', pair);
    await wait(1550);
    async function act(phase, action) {
      await display(phase);
      await wait(350);
      for (const fr of frames) {
        await action(fr);
        await display(phase);
        await wait(300);
      }
      return snapshot();
    }
    pair = await act(0, (fr) => fr.locator('li').first().dragTo(fr.locator('li').nth(1)));
    for (const side of pair) {
      assert.deepEqual(side.titles, moved);
      assert.deepEqual(side.callbacks, [expected.expectEvents[0]]);
      assert.deepEqual(side.inputs, ['dragstart', 'drop']);
    }
    checkpoint('drag', pair);
    await wait(2000);
    pair = await act(1, (fr) => fr.getByRole('button', { name: 'Undo' }).click());
    capturedUndo = pair.map((s) => s.callbacks[1].args[0]);
    for (const side of pair) assert.deepEqual(side.titles, initial);
    assert.deepEqual(capturedUndo, [expected.expectEvents[1].args[0], []]);
    checkpoint('undo', pair);
    await display(1);
    await wait(3450);
    pair = await act(2, (fr) => fr.locator('li').first().getByRole('button').click());
    for (const side of pair) {
      assert.deepEqual(side.titles, moved);
      assert.deepEqual(side.stored, expected.expectStorage['review-order']);
      assert.deepEqual(side.inputs, ['dragstart', 'drop', 'click', 'click']);
    }
    assert.deepEqual(pair[0].callbacks, expected.expectEvents);
    assert.deepEqual(pair[1].callbacks, [
      expected.expectEvents[0],
      { name: 'onOrder', args: [[]] },
      expected.expectEvents[2],
    ]);
    checkpoint('move', pair);
    await wait(1800);
    beforeReload = pair;
    await display(3);
    for (const fr of frames) {
      await Promise.all([
        fr.waitForNavigation({ waitUntil: 'load' }),
        fr.evaluate(() => {
          setTimeout(() => location.reload(), 0);
        }),
      ]);
      await fr.locator('li').first().waitFor();
      assert.equal(await fr.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'reload');
    }
    pair = await display(3, true);
    assert.deepEqual(pair[0].titles, pair[1].titles);
    for (const side of pair) {
      assert.deepEqual(side.titles, moved);
      assert.deepEqual(side.stored, expected.expectStorage['review-order']);
      assert.deepEqual(side.callbacks, []);
    }
    checkpoint('reload', pair);
    await page.screenshot({ path: path.join(media, 'queue-run-poster.png') });
    await wait(2700);
    const seconds = (performance.now() - start) / 1000;
    const video = page.video();
    await context.close();
    assert.deepEqual(errors, []);
    return { video: await video.path(), seconds, snapshots, browser: browser.version() };
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

function encode(recording, media) {
  const mp4 = path.join(media, 'queue-run.mp4'),
    gif = path.join(media, 'queue-run.gif');
  const rawSeconds = +videoStream(recording.video).format.duration;
  const duration = Math.min(rawSeconds, recording.seconds);
  assert.ok(duration >= 12 && duration <= 25, 'Recording duration out of bounds: ' + duration);
  invoke(ffmpeg, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    recording.video,
    '-ss',
    Math.max(0, rawSeconds - duration).toFixed(3),
    '-t',
    duration.toFixed(3),
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    mp4,
  ]);
  invoke(ffmpeg, [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    mp4,
    '-filter_complex',
    '[0:v]fps=10,scale=900:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
    '-loop',
    '0',
    gif,
  ]);
}

async function main() {
  const cfg = await readConfig(path.join(project, 'examples/queue/actlift.json'));
  const tracePath = path.join(project, 'site/evidence/manual-trace.json');
  const trace = await json(tracePath);
  const work = await mkdtemp(path.join(tmpdir(), 'actlift-recording-'));
  const capsule = path.join(work, 'capsule');
  const media = path.join(work, 'media');
  let donor, built;
  try {
    await mkdir(media);
    const manifest = await emitCapsule(cfg, trace, capsule, {});
    const file = 'src/QueueBoard.tsx';
    assert.equal(manifest.boundary.file, file);
    const target = path.join(capsule, 'source', file);
    const original = await readFile(target, 'utf8');
    const from = 'onOrder(previous);',
      to = 'onOrder([]);';
    assert.equal(original.split(from).length, 2);
    const changed = original.replace(from, to);
    await writeFile(target, changed);
    assert.equal(sha(original), sha(await readFile(path.join(cfg.sourceRoot, file))));
    install(capsule);
    invoke(process.execPath, [path.join(capsule, 'node_modules/vite/bin/vite.js'), 'build'], capsule);
    donor = await startDonor(cfg);
    built = await serveBuiltCapsule(capsule);
    const recording = await record({ work, donor, built, media, expected: cfg.variants[0] });
    await built.close();
    built = null;
    await donor.close();
    donor = null;
    encode(recording, media);
    const report = await verify(cfg, trace, capsule);
    assert.equal(report.passed, false);
    assert.deepEqual(report.sourceDrift, [{ side: 'capsule', file }]);
    for (const item of report.cases) {
      assert.deepEqual(item.donor.after, item.capsule.after);
      assert.deepEqual(item.donor.storage, item.capsule.storage);
      assert.ok(item.differences.some((d) => d.field === 'events'));
    }
    const files = {};
    for (const name of ['queue-run.mp4', 'queue-run.gif', 'queue-run-poster.png']) {
      const filepath = path.join(media, name);
      // Decode the complete stream independently of the encoders and inspect its container.
      invoke(ffmpeg, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-xerror',
        '-i',
        filepath,
        '-map',
        '0:v:0',
        '-f',
        'null',
        '-',
      ]);
      const probe = videoStream(filepath),
        s = probe.streams[0],
        bytes = await readFile(filepath);
      files[name] = {
        sha256: sha(bytes),
        bytes: bytes.length,
        width: s.width,
        height: s.height,
        codec: s.codec_name,
        ...(probe.format.duration ? { seconds: Number(probe.format.duration) } : {}),
        fullDecode: 'passed',
      };
    }
    assert.ok(files['queue-run.gif'].bytes < 4_000_000);
    assert.ok(Math.abs(files['queue-run.mp4'].seconds - files['queue-run.gif'].seconds) < 0.25);
    const provenance = {
      recordedUtc: new Date().toISOString(),
      reproduce: 'npm ci && npx playwright-core install chromium && node scripts/record-demo.mjs',
      requires: [
        'Node.js 22.12+',
        'npm',
        'Playwright Chromium with its video encoder',
        'ffmpeg with libx264',
        'ffprobe',
        'Chinese-capable system font for bilingual labels',
      ],
      capture:
        'Native Playwright context video of a local observation page embedding two independently running applications. Chromium input was driven programmatically. The panes are real iframes; the observation labels use values read after each browser action.',
      presentation:
        'The observer fits the queue into each frame, hides the source-only host banner and highlights actual input targets. The retained Undo row uses the callbacks captured immediately after Undo, including after both embedded pages reload. MP4 trims startup only; GIF is sampled from that MP4. The poster is a browser screenshot immediately after reload.',
      toolVersions: {
        node: process.version,
        chromium: recording.browser,
        ffmpeg: invoke(ffmpeg, ['-version']).split(/\r?\n/)[0],
      },
      source: 'examples/queue',
      trace: 'site/evidence/manual-trace.json',
      traceSha256: sha(await readFile(tracePath)),
      boundary: manifest.boundary.file + '#' + manifest.boundary.exportName,
      filesBeforeMutation: manifest.files,
      controlledFault: { file, from, to, sourceSha256: sha(original), modifiedCopySha256: sha(changed) },
      inputSequence: [
        'Native HTML drag from the first item to the second',
        'Click Undo',
        'Click the first row Move button',
        'Reload both application frames',
      ],
      captureCase: cfg.variants[0].name,
      liveObservations: recording.snapshots,
      independentVerification: {
        passed: report.passed,
        sourceDrift: report.sourceDrift,
        cases: report.cases.map((item) => ({
          name: item.name,
          finalDomEqual: true,
          finalStorageEqual: true,
          differences: item.differences.map((d) => d.field),
        })),
      },
      files,
    };
    await writeFile(path.join(media, 'queue-run.json'), JSON.stringify(provenance, null, 2) + '\n');
    const dest = path.join(project, 'site/media');
    await mkdir(dest, { recursive: true });
    // The project can live on another volume from the temporary recording workspace.
    for (const name of [...Object.keys(files), 'queue-run.json']) {
      const pending = path.join(dest, name + '.' + process.pid + '.tmp');
      try {
        await copyFile(path.join(media, name), pending);
        await rename(pending, path.join(dest, name));
      } finally {
        await rm(pending, { force: true });
      }
    }
    console.log(JSON.stringify(files, null, 2));
  } finally {
    try {
      if (built) await built.close();
      if (donor) await donor.close();
    } finally {
      await rm(work, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 });
    }
  }
}

await main();
