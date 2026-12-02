const byId = (name) => document.getElementById(name);
const words = [...document.querySelectorAll('[data-en]')].map((node) => ({
  node,
  zh: node.textContent,
  en: node.dataset.en,
}));
const langKey = 'actlift.site.language';
const original = 'https://github.com/xingchenyd/actlift/blob/v0.1.0/examples/queue/';
let english = false;
try {
  english = localStorage.getItem(langKey) === 'en';
} catch {
  /* Browser storage can be disabled. */
}
let snapshot;
let digests;
let active;
let markUndo;
let verified = false;
let revision = 0;
const text = (zh, en) => (english ? en : zh);
const make = (tag, cls, value) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined) node.textContent = value;
  return node;
};

function renderLabels() {
  document.documentElement.lang = english ? 'en' : 'zh-CN';
  document.title = text('源码导览 · ActLift', 'Source inspector · ActLift');
  byId('lang').textContent = english ? '中文' : 'EN';
  for (const { node, zh, en } of words) node.textContent = text(zh, en);
  if (active) {
    byId('size').textContent = text(
      active.source.trimEnd().split('\n').length + ' 行',
      active.source.trimEnd().split('\n').length + ' lines',
    );
    byId('integrity').textContent = verified
      ? text('已在浏览器核对 SHA-256', 'SHA-256 verified in this browser')
      : text('可对照提取清单核验', 'See the manifest to verify');
  }
}

function nodeFor(file) {
  const button = make('button', 'node', file.split('/').at(-1));
  button.type = 'button';
  button.dataset.file = file;
  button.append(make('span', '', file === snapshot.entry ? 'ENTRY' : file.split('.').at(-1).toUpperCase()));
  button.onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('file', file);
    url.hash = '';
    history.pushState(null, '', url);
    selectFromURL();
  };
  return button;
}

function drawGraph() {
  const root = snapshot.modules.find((x) => x.file === snapshot.entry);
  const branches = make('div', 'branches');
  for (const file of root.imports) {
    const branch = make('div', 'branch');
    branch.append(nodeFor(file));
    branches.append(branch);
  }
  byId('graph').replaceChildren(nodeFor(root.file), branches);
}

function highlight(line, content) {
  // Render tokens as text nodes. TS/JSX markup must remain inert source text.
  const parts =
    /('[^'\n]*'|"[^"\n]*"|\b(?:import|from|export|default|function|return|const|let|if|type|new|void|string|number|boolean)\b|\b[A-Za-z_$][\w$]*(?=\())/g;
  let last = 0;
  for (const found of content.matchAll(parts)) {
    line.append(document.createTextNode(content.slice(last, found.index)));
    const word = found[0];
    const category = /^['"]/.test(word) ? 'str' : content[found.index + word.length] === '(' ? 'fn' : 'key';
    line.append(make('span', 'tok-' + category, word));
    last = found.index + word.length;
  }
  line.append(document.createTextNode(content.slice(last)));
}

async function selectFromURL(scrollToCode = false) {
  const url = new URL(location.href);
  const file = url.hash === '#undo' ? snapshot.entry : url.searchParams.get('file');
  active =
    snapshot.modules.find((x) => x.file === file) || snapshot.modules.find((x) => x.file === snapshot.entry);
  const token = ++revision;
  markUndo = url.hash === '#undo';
  for (const button of document.querySelectorAll('.node'))
    button.setAttribute('aria-pressed', String(button.dataset.file === active.file));
  byId('active-file').textContent = active.file;
  byId('digest').textContent = active.sha256;
  byId('raw').href = original + active.file.split('/').map(encodeURIComponent).join('/');
  const lines = document.createDocumentFragment();
  let focus;
  active.source
    .trimEnd()
    .split('\n')
    .forEach((row, index) => {
      const line = make('span', 'line');
      const number = make('span', 'lineno', String(index + 1));
      number.setAttribute('aria-hidden', 'true');
      line.append(number);
      highlight(line, row);
      if (markUndo && row.trim() === 'onOrder(previous);') {
        line.classList.add('marked');
        focus = line;
        byId('raw').href += '#L' + (index + 1);
      }
      lines.append(line);
    });
  byId('code').replaceChildren(lines);
  const viewport = byId('code-scroll');
  viewport.scrollTop = 0;
  if (focus)
    viewport.scrollTop = Math.max(
      0,
      focus.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientHeight / 2,
    );
  if (scrollToCode && matchMedia('(max-width:760px)').matches)
    byId('active-file').scrollIntoView({ block: 'start' });
  verified = false;
  renderLabels();
  if (!crypto.subtle) return;
  const bytes = new TextEncoder().encode(active.source);
  const expected = digests.get(active.file);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  if (token !== revision) return;
  verified = [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, '0')).join('') === expected;
  renderLabels();
  if (!verified)
    byId('integrity').textContent = text(
      '文件与清单的摘要不同',
      'File digest differs from the extraction manifest',
    );
}

byId('lang').onclick = () => {
  english = !english;
  try {
    localStorage.setItem(langKey, english ? 'en' : 'zh');
  } catch {
    /* Optional preference. */
  }
  renderLabels();
};
renderLabels();
try {
  const responses = await Promise.all([fetch('snapshot.json'), fetch('../evidence/queue-manifest.json')]);
  for (const response of responses) if (!response.ok) throw new Error('HTTP ' + response.status);
  const [index, manifest] = await Promise.all(responses.map((response) => response.json()));
  snapshot = index;
  digests = new Map(manifest.files.map((entry) => [entry.path, entry.sha256]));
  drawGraph();
  await selectFromURL();
  byId('undo').onclick = (e) => {
    e.preventDefault();
    history.pushState(null, '', byId('undo').href);
    selectFromURL(true);
  };
  window.addEventListener('popstate', () => selectFromURL());
} catch (error) {
  byId('active-file').textContent = text('未能载入源码', 'Could not load source');
  byId('code').textContent = error.message;
}
