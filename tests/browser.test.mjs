import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { once } from 'node:events';
import { capture, runCase } from '../src/browser.mjs';

const html = `<!doctype html><meta charset="utf-8">
<main id="sample" data-actlift-file="src/Card.tsx">
  <button data-id="add" data-actlift-file="src/Button.tsx">Add</button>
  <input data-id="name" aria-label="Name"><input type="checkbox" data-id="check">
  <span data-id="result"></span>
  <div data-id="from" draggable="true">Drag</div><div data-id="to">Drop here</div>
  <button data-id="later">Later</button><button data-id="bad">Bad request</button>
  <button data-id="throw">Throw error</button>
</main><span class="external">outside</span>
<script>
const events = window.__ACTLIFT_EVENTS__ = [{name:'mounted',args:[]}];
const item = id => document.querySelector('[data-id="'+id+'"]');
const display = () => { item('result').textContent = String(JSON.parse(localStorage.getItem('n') || '0')); };
display();
item('add').onclick = event => {
  localStorage.setItem('n', JSON.stringify(Number(item('result').textContent) + 1));
  display(); events.push({name:'added',args:[event.isTrusted]});
};
item('name').onkeydown = event => { if(event.key === 'Enter') events.push({name:'submit',args:[item('name').value]}) };
item('name').oninput = event => events.push({name:'input',args:[event.target.value]});
item('from').ondragstart = event => event.dataTransfer.setData('text/plain', 'source');
item('to').ondragover = event => event.preventDefault();
item('to').ondrop = event => { event.preventDefault(); events.push({name:'drop',args:[event.dataTransfer.getData('text/plain')]}); };
item('later').onclick = async () => { const value = await (await fetch('/late')).text(); item('result').textContent = value; localStorage.setItem('raw',value); };
item('bad').onclick = () => fetch('/bad');
item('throw').onclick = () => { throw new Error('broken component'); };
</script>`;
let server, url;
before(async () => {
  server = createServer((request, response) => {
    if (request.url === '/late') { setTimeout(() => response.end('done'), 420); return; }
    if (request.url === '/bad') { response.writeHead(503); response.end(); return; }
    if (request.url.startsWith('/variant/')) {
      const names = request.url.endsWith('/one') ? ['Pine', 'Oak'] : ['Elm', 'Birch'];
      const buttons = names.map(name => '<li><button role="button" data-id="' + name + '" aria-label="' + name + '" onclick="this.closest(\'main\').querySelector(\'output\').textContent=this.textContent">' + name + '</button></li>').join('');
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end('<main id="list"><ol>' + buttons + '</ol><output>none</output></main>'); return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end(html);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = 'http://127.0.0.1:' + server.address().port;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); });
const root = '#sample';
const select = id => '[data-id="' + id + '"]';
const action = (type, id, rest = {}) => ({ type, selector: select(id), ...rest });
const observations = [
  { name: 'result', selector: select('result'), read: 'text' },
  { name: 'items', selector: 'button[data-id="add"]', read: 'texts' },
  { name: 'name', selector: select('name'), read: 'value' },
  { name: 'check', selector: select('check'), read: 'checked' },
  { name: 'outside', selector: '.external', read: 'count' },
  { name: 'owner', selector: ':root', read: 'attribute', attribute: 'data-actlift-file' },
];
const mounted = { name: 'mounted', args: [] };
const added = { name: 'added', args: [true] };

test('trusted input, scoped observations, callback order and storage across reload', async () => {
  const actions = [action('click','add'), action('click','add'), { type: 'reload' }, action('fill','name',{value:'Lena'}), action('press','name',{key:'Enter'}), action('click','check'), action('drag','from',{to:select('to')})];
  const trace = await capture({ url, root, actions });
  assert.deepEqual(trace.actions, actions);
  assert.ok(trace.evidence['src/Card.tsx'] >= trace.evidence['src/Button.tsx']);
  assert.ok(trace.evidence['src/Button.tsx'] > 0);
  const result = await runCase({ url, root, actions: trace.actions, observations, storageKeys: ['n', 'missing'] });
  assert.deepEqual(result.before, { result:'0', items:['Add'], name:'', check:false, outside:0, owner:'src/Card.tsx' });
  assert.deepEqual(result.after, { ...result.before, result:'2', name:'Lena', check:true });
  assert.deepEqual(result.beforeEvents, [mounted]);
  assert.deepEqual(result.events, [mounted, added, added, mounted, {name:'input',args:['Lena']}, {name:'submit',args:['Lena']}, {name:'drop',args:['source']}]);
  assert.deepEqual(result.beforeStorage, { n:null, missing:null });
  assert.deepEqual(result.storage, { n:2, missing:null });
  assert.deepEqual(result.steps.slice(0,3).map(({step,type,state,storage,events}) => [step,type,state.result,storage.n,events]), [
    [1,'click','1',1,[mounted,added]], [2,'click','2',2,[mounted,added,added]], [3,'reload','2',2,[mounted,added,added,mounted]]
  ]);
  assert.deepEqual(result.steps.at(-1).state, result.after);
});

test('manual native input and HTML drag capture replay under real Chromium', async () => {
  const trace = await capture({ url, root, headless: true, onReady: async ({ page }) => {
    await page.locator(select('add')).click();
    await page.locator(select('name')).pressSequentially('abc');
    await page.locator(select('name')).press('Enter');
    await page.locator(select('from')).dragTo(page.locator(select('to')));
  } });
  assert.deepEqual(trace.actions, [action('click','add'), ...['a','b','c','Enter'].map(key => action('press','name',{key})), action('drag','from',{to:select('to')})]);
  const { after, events } = await runCase({ url, root, actions:trace.actions, observations });
  assert.equal(after.name, 'abc');
  assert.equal(after.result, '1');
  assert.deepEqual(events, [mounted, added, ...['a','ab','abc'].map(value => ({name:'input',args:[value]})), {name:'submit',args:['abc']}, {name:'drop',args:['source']}]);
});

test('slow fetch, raw storage and separate contexts are observable', async () => {
  const result = await runCase({ url, root, actions:[action('click','later')], observations, storageKeys:['raw','n'] });
  assert.equal(result.before.result, '0');
  assert.equal(result.after.result, 'done');
  assert.deepEqual(result.storage, { raw:'done', n:null });
});

test('browser runtime errors and failed HTTP requests fail the case', async () => {
  await assert.rejects(runCase({ url, root, actions:[action('click','bad')], observations }), /HTTP 503/);
  await assert.rejects(runCase({ url, root, actions:[action('click','throw')], observations }), /broken component/);
});

test('manual coordinate drags surface an explicit unsupported error', async () => {
  await assert.rejects(capture({ url, root, headless:true, onReady: async ({ page }) => {
    const box = await page.locator(select('add')).boundingBox();
    await page.mouse.move(box.x + 1, box.y + 1);
    await page.mouse.down();
    await page.mouse.move(box.x + 13, box.y + 2, { steps:3 });
    await page.mouse.up();
  } }), /pointer drags/);
});

test('a manual position trace follows the second list slot across renamed records, with no identity fallback', async () => {
  const root = '#list';
  const observations = [{ name:'picked', selector:'output', read:'text' }];
  const manual = { url:url + '/variant/one', root, headless:true, onReady: async ({ page }) => {
    await page.getByRole('button', { name:'Oak' }).click();
  } };
  const position = await capture({ ...manual, targeting:'position' });
  assert.equal(position.targeting, 'position');
  assert.equal(position.actions[0].selector, ':scope > ol > li:nth-of-type(2) > button[role="button"]');
  const second = { url:url + '/variant/two', root, observations };
  const { after } = await runCase({ ...second, actions: position.actions });
  assert.equal(after.picked, 'Birch');
  const identity = await capture(manual);
  assert.equal(identity.targeting, 'identity');
  assert.equal(identity.actions[0].selector, '[data-id="Oak"]');
  await assert.rejects(runCase({ ...second, actions:identity.actions, timeoutMs:600 }), /Action 1.*failed/);
  const scripted = [action('click','Oak')];
  const supplied = await capture({url:manual.url,root,actions:scripted,targeting:'position'});
  assert.deepEqual(supplied.actions, scripted);
});
