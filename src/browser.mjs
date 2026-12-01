import { createInterface } from 'node:readline/promises';
import { chromium } from 'playwright-core';

const defaultTimeoutMs = 5000;
const settleMs = 180;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function withPage({ url, headless, timeoutMs }, callback) {
  const executablePath = process.env.ACTLIFT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROMIUM_EXECUTABLE_PATH;
  const browser = await chromium.launch({ headless, executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(timeoutMs);
    const errors = [];
    const pending = new Set();
    page.on('pageerror', error => errors.push('Page error: ' + error.message));
    page.on('crash', () => errors.push('The page crashed'));
    const isRelevant = request => /^https?:/.test(request.url()) && !new URL(request.url()).pathname.endsWith('/favicon.ico');
    page.on('request', request => {
      if (isRelevant(request) && ['document','script','xhr','fetch'].includes(request.resourceType())) pending.add(request);
    });
    page.on('requestfinished', request => pending.delete(request));
    page.on('requestfailed', request => {
      pending.delete(request);
      const reason = request.failure()?.errorText || 'unknown error';
      if (isRelevant(request) && !reason.includes('ERR_ABORTED')) errors.push(request.method() + ' ' + request.url() + ' ' + reason);
    });
    page.on('response', response => {
      if (response.status() >= 400 && isRelevant(response.request())) errors.push('HTTP ' + response.status() + ' ' + response.url());
    });
    function assertHealthy() {
      if (errors.length) throw new Error([...new Set(errors)].join('\n'));
    }
    async function open() {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
      assertHealthy();
    }
    const result = await callback({ page, browser, open, assertHealthy, pending });
    assertHealthy();
    return result;
  } finally {
    await browser.close();
  }
}

function target(root, selector) {
  if (typeof selector !== 'string' || !selector) throw new Error('An action requires a CSS selector');
  return selector === ':root' ? root : root.locator('css=' + selector);
}

async function perform(page, root, action) {
  if (action.type === 'reload') {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await root.waitFor({ state: 'attached' });
    return;
  }
  const element = target(root, action.selector);
  switch (action.type) {
    case 'click': return element.click();
    case 'press': return element.press(action.key);
    case 'fill': return element.fill(action.value);
    case 'drag': return element.dragTo(target(root, action.to));
    default: throw new Error('Unsupported action: ' + String(action.type));
  }
}

// Runs in every new top-level document. Manual capture represents DOM-targeted
// controls with CSS and records HTML drag-and-drop by its two endpoints. Freehand,
// canvas gestures, pointer-distance sliders, and cross-frame gestures need a richer format.
function installRecorder({ selector, manual, targeting }) {
  if (window !== window.top) return;
  let pending = Promise.resolve();
  const send = message => { pending = pending.then(() => window.__actliftRecord(message)); };
  window.__actliftFlush = () => pending;
  send({ kind: 'document', navigation: performance.getEntriesByType('navigation')[0]?.type });
  const root = () => document.querySelector(selector);
  function locate(element, scope) {
    if (element === scope) return ':root';
    if (targeting === 'position') {
      const path = [];
      for (let node = element; node !== scope; node = node.parentElement) {
        const tag = node.localName;
        const peers = [...node.parentElement.children].filter(peer => peer.localName === tag);
        const role = node.getAttribute('role');
        let step = CSS.escape(tag);
        if (role) step += '[role="' + CSS.escape(role) + '"]';
        if (peers.length > 1) step += ':nth-of-type(' + (peers.indexOf(node) + 1) + ')';
        path.unshift(step);
      }
      return ':scope > ' + path.join(' > ');
    }
    const unique = css => scope.querySelectorAll(css).length === 1 && scope.querySelector(css) === element;
    for (const attr of ['data-testid', 'data-test', 'data-id', 'id', 'name', 'aria-label']) {
      const value = element.getAttribute(attr);
      if (value) {
        const css = '[' + attr + '="' + CSS.escape(value) + '"]';
        if (unique(css)) return css;
      }
    }
    const tag = CSS.escape(element.localName);
    if (unique(tag)) return tag;
    const parts = [];
    for (let current = element; current && current !== scope; current = current.parentElement) {
      const index = Array.prototype.indexOf.call(current.parentElement.children, current) + 1;
      parts.unshift(CSS.escape(current.localName) + ':nth-child(' + index + ')');
      const suffix = parts.join(' > ');
      if (unique(suffix)) return suffix;
    }
    return ':scope > ' + parts.join(' > ');
  }
  function source(event) {
    const scope = root();
    const node = event.composedPath()[0];
    if (!event.isTrusted || !scope || !(node instanceof Element)) return;
    if (!scope.contains(node)) {
      if (manual && scope.contains(event.target)) send({ kind: 'error', detail: 'Shadow DOM interactions cannot be recorded with light-DOM CSS selectors' });
      return;
    }
    return { scope, node };
  }
  function evidence({ scope, node }) {
    const weights = Object.create(null);
    let distance = 0;
    for (let current = node; current; current = current.parentElement) {
      const file = current.getAttribute('data-actlift-file');
      if (file) weights[file] = Math.max(weights[file] || 0, current === scope ? 8 : Math.max(1, 5 - distance));
      if (current === scope) break;
      distance++;
    }
    if (Object.keys(weights).length) send({ kind: 'evidence', weights });
  }
  const record = action => send({ kind: 'action', action });
  const unsupported = detail => send({ kind: 'error', detail });
  let pointerStart;
  let nativeDrag;
  let pressedTarget;
  let dropped = false;
  const fillable = el => el.isContentEditable || el.localName === 'textarea' ||
    (el.localName === 'input' && ['text','email','number','search','tel','url','date','time','month','week','datetime-local'].includes(el.type));
  const controls = new Set(['Enter','Escape','Tab','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown']);
  const listen = (type, fn) => window.addEventListener(type, fn, { capture: true });
  for (const type of ['pointerdown', 'click', 'input', 'keydown', 'drop']) {
    listen(type, event => {
      const hit = source(event);
      if (!hit) return;
      evidence(hit);
      if (!manual) return;
      const { node, scope } = hit;
      const selector = locate(node, scope);
      if (type === 'pointerdown') {
        pointerStart = { selector, x: event.clientX, y: event.clientY };
        if (event.button !== 0) unsupported('Only primary-button pointer interactions are supported');
      } else if (type === 'click' && event.detail > 0) {
        if (node.matches('input[type=file], input[type=color], select')) unsupported('File, color, and select pickers are not supported');
        else record({ type: 'click', selector });
      } else if (type === 'input') {
        if (node.matches('input[type=password]')) unsupported('Password values are not recorded');
        else if (pressedTarget === node) return; // Replaying the trusted key dispatches its own input event.
        else if (fillable(node)) record({ type: 'fill', selector, value: node.isContentEditable ? node.innerText : node.value });
        else if (!node.matches('input[type=checkbox], input[type=radio]')) unsupported('Unsupported input control: ' + node.localName + '/' + node.type);
      } else if (type === 'keydown' && !event.isComposing) {
        const key = event.key === ' ' ? 'Space' : event.key;
        const mods = ['Control','Alt','Shift','Meta'].filter(mod => event.getModifierState(mod));
        if (['Control','Alt','Shift','Meta','Dead','Process','Unidentified'].includes(key)) return;
        if (node.matches('input[type=password]')) { unsupported('Password values are not recorded'); return; }
        if (key === 'F5' || ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'r')) return;
        if ((event.ctrlKey || event.metaKey) && ['v','x'].includes(key.toLowerCase())) return;
        if (key === 'Space' || /^[ -~]$/.test(key) || ['Backspace','Delete'].includes(key) || controls.has(key) || !fillable(node) || mods.length) {
          pressedTarget = node;
          record({ type: 'press', selector, key: [...mods, key].join('+') });
        }
      } else if (type === 'drop' && nativeDrag) {
        dropped = true;
        record({ type: 'drag', selector: nativeDrag, to: selector });
      }
    });
  }
  if (!manual) return;
  listen('keyup', () => { pressedTarget = undefined; });
  listen('focusout', () => { pressedTarget = undefined; });
  listen('dragstart', event => {
    const hit = source(event);
    if (hit) { nativeDrag = locate(hit.node, hit.scope); dropped = false; }
  });
  listen('dragend', () => {
    if (nativeDrag && !dropped) unsupported('Native drag did not drop on a target inside the recorded root');
    nativeDrag = undefined;
    pointerStart = undefined;
  });
  listen('pointerup', event => {
    if (event.isTrusted && pointerStart && !nativeDrag && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 6) {
      unsupported('Coordinate or freehand pointer drags cannot be replayed by endpoint selectors');
    }
    pointerStart = undefined;
  });
  listen('pointercancel', () => { pointerStart = undefined; });
}

async function waitForEnter() {
  if (!process.stdin.isTTY) throw new Error('Manual capture requires an interactive terminal or an onReady callback');
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try { await terminal.question('Interact with the component, then press Enter here to finish. '); }
  finally { terminal.close(); }
}

/** Capture a scripted trace, or manually interact until onReady({page,browser}) returns / terminal Enter.
 * For manual traces, identity prefers stable data/label attributes. Position records a CSS path
 * relative to the exact selected root, using structural indices, tag and explicit role.
 * All scripted actions retain their supplied selectors, in either mode. A missing selector fails. */
export async function capture({ url, root, actions, headless, onReady, targeting = 'identity', timeoutMs = defaultTimeoutMs }) {
  const manual = actions === undefined;
  if (!manual && !Array.isArray(actions)) throw new Error('actions must be an array');
  if (!['identity','position'].includes(targeting)) throw new Error('targeting must be identity or position');
  return withPage({ url, headless: headless ?? !manual, timeoutMs }, async ({ page, browser, open, assertHealthy }) => {
    const evidence = Object.create(null);
    const recorded = [];
    const problems = [];
    let documents = 0;
    await page.exposeBinding('__actliftRecord', (_sender, item) => {
      if (item.kind === 'document') {
        if (documents++ && manual) {
          if (item.navigation === 'reload') recorded.push({ type: 'reload' });
          else problems.push('Manual capture supports same-page actions and reload, not document navigation');
        }
      } else if (item.kind === 'evidence') {
        for (const [file, weight] of Object.entries(item.weights)) evidence[file] = (evidence[file] || 0) + weight;
      } else if (item.kind === 'error') problems.push(item.detail);
      else if (item.kind === 'action') recorded.push(item.action);
    });
    await page.addInitScript(installRecorder, { selector: root, manual, targeting });
    await open();
    const scope = page.locator('css=' + root);
    await scope.waitFor({ state: 'attached' });
    if (onReady) await onReady({ page, browser });
    if (manual && !onReady) await waitForEnter();
    for (const action of actions || []) {
      await page.evaluate(() => window.__actliftFlush());
      await perform(page, scope, action);
      assertHealthy();
    }
    await page.evaluate(() => window.__actliftFlush());
    if (problems.length) throw new Error([...new Set(problems)].join('\n'));
    return { version: 1, root, targeting, actions: manual ? recorded : actions, evidence: { ...evidence } };
  });
}

function readPage(scope, { observations, storageKeys }) {
  const state = Object.create(null);
  for (const { name, selector, read, attribute } of observations) {
    if (!name || Object.hasOwn(state, name)) throw new Error('Observation names must be nonempty and unique: ' + name);
    const matches = selector === ':root' ? [scope] : [...scope.querySelectorAll(selector)];
    if (read === 'count') { state[name] = matches.length; continue; }
    const text = el => (el.innerText ?? el.textContent ?? '').trim();
    if (read === 'texts') { state[name] = matches.map(text); continue; }
    if (matches.length !== 1) return { waiting: 'Observation "' + name + '" requires one match for ' + selector + ', found ' + matches.length };
    const el = matches[0];
    switch (read) {
      case 'text': state[name] = text(el); break;
      case 'attribute':
        if (!attribute) throw new Error('Attribute name required: ' + name);
        state[name] = el.getAttribute(attribute); break;
      case 'value':
      case 'checked':
        if (!(read in el)) throw new Error('Observation "' + name + '" cannot read ' + read + ' from ' + el.tagName);
        state[name] = el[read]; break;
      default: throw new Error('Unsupported observation read: ' + String(read));
    }
  }
  const events = window.__ACTLIFT_EVENTS__ ?? [];
  if (!Array.isArray(events)) throw new Error('window.__ACTLIFT_EVENTS__ must be an array');
  const storage = Object.create(null);
  for (const key of storageKeys) {
    const aliases = window.__ACTLIFT_STORAGE_KEYS__ || {};
    const raw = localStorage.getItem(Object.hasOwn(aliases, key) ? aliases[key] : key);
    try { storage[key] = JSON.parse(raw); }
    catch { storage[key] = raw; }
  }
  return { state, events, storage, timeOrigin: performance.timeOrigin };
}

async function stableSnapshot(scope, options, assertHealthy, pending, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let previous, since;
  while (true) {
    assertHealthy();
    const result = await scope.evaluate(readPage, options, { timeout: Math.max(1, deadline - Date.now()) });
    const signature = JSON.stringify(result);
    const now = Date.now();
    if (result.waiting || pending.size || signature !== previous) { previous = signature; since = now; }
    else if (now - since >= settleMs) return result;
    if (now >= deadline) throw new Error(result.waiting || ('Observed state, callback events or network requests did not stabilize within ' + timeoutMs + 'ms'));
    await delay(Math.min(50, deadline - now));
  }
}

/** Replays trusted input in a new browser context and records a settled snapshot after every action.
 * 'events' includes initial events
 * plus all documents across explicit reloads; beforeEvents is the initial prefix.
 * Quiet observations/events for 180 ms indicate settling. Open-ended asynchronous
 * background work is outside this guarantee. Observation selectors are root-relative CSS. */
export async function runCase({ url, root, actions, observations, storageKeys = [], timeoutMs = defaultTimeoutMs }) {
  return withPage({ url, headless: true, timeoutMs }, async ({ page, open, assertHealthy, pending }) => {
    await open();
    const scope = page.locator('css=' + root);
    await scope.waitFor({ state: 'attached' });
    const read = items => stableSnapshot(scope, { observations: items, storageKeys }, assertHealthy, pending, timeoutMs);
    const start = await read(observations);
    const previousEvents = [];
    const steps = [];
    let last = start;
    for (const [index, action] of actions.entries()) {
      try {
        if (action.type === 'reload') previousEvents.push(...(await read([])).events);
        await perform(page, scope, action);
        const next = await read(observations);
        if (next.timeOrigin !== last.timeOrigin && action.type !== 'reload') throw new Error('Unexpected cross-document navigation; only explicit reload is supported');
        steps.push({step:index + 1, type:action.type, state:next.state, events:[...previousEvents, ...next.events], storage:next.storage});
        last = next;
      } catch (error) {
        throw new Error('Action ' + (index + 1) + ' (' + action.type + ') failed: ' + error.message, { cause: error });
      }
    }
    return { before: start.state, after: last.state, beforeEvents: start.events, events: [...previousEvents, ...last.events], beforeStorage: start.storage, storage: last.storage, steps };
  });
}
