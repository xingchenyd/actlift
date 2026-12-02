'use strict';
const $ = (selector) => document.querySelector(selector);
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const local = {
  get: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
  remove: (key) => {
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};
const translated = [...document.querySelectorAll('[data-en]')].map((node) => [
  node,
  node.textContent,
  node.dataset.en,
]);
let language = local.get('actlift.site.language') === 'en' ? 'en' : 'zh';
const t = (zh, en) => (language === 'zh' ? zh : en);
let dataset = 'editorial';
let report,
  activeCase,
  stepIndex = 0,
  serial = 0;
let lastLive = '';
let queueActions = [];
const storageKey = () => 'actlift:review-queue:' + dataset + ':review-order';
const reports = new Map();
const reportURL = () => './evidence/' + $('#feature').value + '-' + $('#mode').value + '.json';
const names = {
  drag: ['拖放', 'Drag'],
  click: ['点击', 'Click'],
  fill: ['填入', 'Fill'],
  press: ['按键', 'Press'],
  reload: ['刷新', 'Reload'],
};
function renderLanguage(writePreference = false) {
  const english = language === 'en';
  document.documentElement.lang = english ? 'en' : 'zh-CN';
  document.title = t('ActLift — 可重放的 React 交互', 'ActLift — Replayable React interactions');
  translated.forEach(([node, zh, en]) => {
    node.textContent = english ? en : zh;
  });
  $('#lang').textContent = english ? '中文' : 'EN';
  $('#lang').lang = english ? 'zh-CN' : 'en';
  $('#lang').setAttribute('aria-label', english ? '切换成中文' : 'Switch to English');
  if (writePreference) local.set('actlift.site.language', language);
  lastLive = '';
  readLive();
  if (report) drawReport();
}
function readLive() {
  const frame = $('#demo');
  let titles = [],
    events = [],
    ready = false,
    store = null;
  try {
    const win = frame.contentWindow;
    titles = [...win.document.querySelectorAll('.card-title')].map((node) => node.textContent);
    ready = !!win.document.querySelector('.queue-board');
    events = win.__ACTLIFT_EVENTS__ || [];
    store = win.localStorage.getItem(storageKey());
  } catch {}
  const signature = JSON.stringify([ready, titles, events, store, language]);
  if (lastLive === signature) return;
  lastLive = signature;
  $('#live-order').replaceChildren(
    ...(ready
      ? titles.map((title) => element('span', title))
      : [element('span', t('正在加载…', 'Loading…'))]),
  );
  const latest = events.at(-1);
  $('#live-event').textContent = latest
    ? latest.name + '(' + latest.args.map((arg) => JSON.stringify(arg)).join(', ') + ')'
    : t('等待操作', 'Waiting for input');
  $('#live-store').textContent = store ?? t('尚未写入', 'No stored value');
}
function mountDemo(reset) {
  if (reset) local.remove(storageKey());
  local.set('actlift.site.dataset', dataset);
  const path = './demo/?case=' + encodeURIComponent(dataset);
  $('#demo').src = path;
  $('#open-demo').href = path;
  for (const btn of document.querySelectorAll('[data-case]'))
    btn.setAttribute('aria-pressed', String(btn.dataset.case === dataset));
  lastLive = '';
}
$('#datasets').addEventListener('click', (event) => {
  const button = event.target.closest('[data-case]');
  if (!button || button.dataset.case === dataset) return;
  dataset = button.dataset.case;
  mountDemo(false);
});
$('#refresh').addEventListener('click', () => mountDemo(false));
$('#reset').addEventListener('click', () => mountDemo(true));
$('#demo').addEventListener('load', readLive);
setInterval(() => {
  if (!document.hidden) readLive();
}, 250);

function buildCard(title, snapshot, other, isExport) {
  const card = element('article', undefined, 'compare-card');
  const header = element('header');
  header.append(element('h3', title));
  const entries = [
    [t('页面观察值', 'DOM observations'), snapshot.state, other.state],
    [t('累计回调', 'Callbacks so far'), snapshot.events, other.events],
    [t('本地存储', 'Local storage'), snapshot.storage, other.storage],
  ];
  if (isExport) {
    const differs = entries.some(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b));
    header.append(
      element(
        'span',
        differs ? t('本步有差异', 'Mismatch here') : t('本步一致', 'Step matches'),
        differs ? 'verdict bad' : 'verdict',
      ),
    );
  }
  card.append(header);
  for (const [label, value, counterpart] of entries) {
    const mismatch = isExport && JSON.stringify(value) !== JSON.stringify(counterpart);
    const row = element('div', undefined, mismatch ? 'value-row mismatch' : 'value-row');
    const code =
      Array.isArray(value) && value.length
        ? value
            .map(
              (item) =>
                item.name + '(' + item.args.map((arg) => JSON.stringify(arg)).join(', ') + ')',
            )
            .join('\n')
        : JSON.stringify(value);
    row.append(element('small', label), element('code', code));
    card.append(row);
  }
  return card;
}
function snapshot(result, index) {
  if (index === 0)
    return { state: result.before, events: result.beforeEvents, storage: result.beforeStorage };
  return result.steps[index - 1];
}
function drawReport() {
  if (!activeCase) return;
  const steps = $('#steps');
  const all = activeCase.donor.steps || [];
  const controls = [
    t('开始', 'Start'),
    ...all.map(({ step, type }) => {
      const action = $('#feature').value === 'queue' ? queueActions[step - 1] : undefined;
      let label = names[type] ? t(...names[type]) : type;
      if (type === 'click' && action?.selector === '.undo') label = t('撤销', 'Undo');
      if (type === 'click' && action?.selector.endsWith(' .move')) label = t('下移', 'Move down');
      return step + ' · ' + label;
    }),
  ];
  steps.replaceChildren(
    ...controls.map((name, i) => {
      const button = element('button', name);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(i === stepIndex));
      button.addEventListener('click', () => {
        stepIndex = i;
        drawReport();
        $('#steps').children[i].focus({ preventScroll: true });
      });
      return button;
    }),
  );
  const donor = snapshot(activeCase.donor, stepIndex),
    capsule = snapshot(activeCase.capsule, stepIndex);
  if (!donor || !capsule) {
    $('#comparison').replaceChildren(
      element(
        'p',
        t('报告没有这个步骤的数据。', 'This report has no data for this step.'),
        'empty',
      ),
    );
    return;
  }
  $('#comparison').replaceChildren(
    buildCard(t('源应用', 'Source application'), donor, capsule, false),
    buildCard(t('独立导出', 'Standalone export'), capsule, donor, true),
  );
}
function selectVariant() {
  activeCase = report?.cases.find((item) => item.name === $('#variant').value);
  if (!activeCase) return;
  const steps = activeCase.donor.steps || [];
  const mismatch = steps.findIndex((a, index) => {
    const b = activeCase.capsule.steps?.[index];
    return (
      !b ||
      ['state', 'events', 'storage'].some(
        (key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]),
      )
    );
  });
  stepIndex = mismatch >= 0 ? mismatch + 1 : steps.length;
  drawReport();
}
async function loadReport() {
  const id = ++serial,
    url = reportURL();
  $('#raw').href = url;
  try {
    if (!reports.has(url)) {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      reports.set(url, await res.json());
    }
    if (id !== serial) return;
    const previous = $('#variant').value;
    report = reports.get(url);
    const select = $('#variant');
    select.replaceChildren();
    for (const item of report.cases) select.add(new Option(item.name, item.name));
    if (report.cases.some((item) => item.name === previous)) select.value = previous;
    selectVariant();
  } catch {
    if (id !== serial) return;
    report = activeCase = undefined;
    $('#variant').replaceChildren();
    $('#steps').replaceChildren();
    $('#comparison').replaceChildren(
      element(
        'p',
        t(
          '未能读取这份报告。可从上方链接查看原始 JSON。',
          'Unable to load this report. Open the JSON using the link above.',
        ),
        'empty',
      ),
    );
  }
}
$('#feature').addEventListener('change', loadReport);
$('#mode').addEventListener('change', loadReport);
$('#variant').addEventListener('change', selectVariant);
$('#lang').addEventListener('click', () => {
  language = language === 'en' ? 'zh' : 'en';
  renderLanguage(true);
});
$('#copy').addEventListener('click', async () => {
  const code = $('#commands');
  let copied = false;
  try {
    await navigator.clipboard.writeText(code.textContent);
    copied = true;
  } catch {
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    try {
      copied = document.execCommand('copy');
    } catch {}
  }
  $('#copy').textContent = copied ? t('已复制', 'Copied') : t('已选中命令', 'Commands selected');
  setTimeout(() => {
    $('#copy').textContent = t('复制命令', 'Copy commands');
  }, 1700);
});
const previousDataset = local.get('actlift.site.dataset');
if (['editorial', 'new-host'].includes(previousDataset)) dataset = previousDataset;
mountDemo(false);
renderLanguage();
loadReport();
$('#show-upstream').addEventListener('click', async () => {
  $('#feature').value = 'upstream';
  $('#mode').value = 'pass';
  await loadReport();
  if (report && [...$('#variant').options].some((option) => option.value === 'rgba')) {
    $('#variant').value = 'rgba';
    selectVariant();
  }
  $('#evidence .report').scrollIntoView({
    block: 'start',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
  $('#feature').focus({ preventScroll: true });
});
fetch('./evidence/queue-trace.json')
  .then((res) => (res.ok ? res.json() : null))
  .then((trace) => {
    queueActions = trace?.actions || [];
    if (report) drawReport();
  })
  .catch(() => {});

const movie = $('#run-video');
let checkpoints = [];
function showChapters() {
  const container = $('#chapters');
  const labels = {
    drag: ['拖放', 'Drag'],
    undo: ['撤销', 'Undo'],
    move: ['下移', 'Move'],
    reload: ['刷新', 'Reload'],
  };
  container.replaceChildren(
    ...checkpoints.map((point) => {
      const button = element('button');
      button.type = 'button';
      button.append(
        element('b', point.seconds.toFixed(1) + 's'),
        element('span', t(...labels[point.name])),
      );
      button.addEventListener('click', () => {
        const seek = () => {
          movie.pause();
          movie.currentTime = Math.min(point.seconds, movie.duration);
          highlightChapter();
        };
        if (movie.readyState >= 1) seek();
        else {
          movie.addEventListener('loadedmetadata', seek, { once: true });
          movie.load();
        }
      });
      return button;
    }),
  );
  highlightChapter();
}
function highlightChapter() {
  const current = checkpoints.filter((point) => point.seconds <= movie.currentTime + 0.025).at(-1);
  [...$('#chapters').children].forEach((button, i) =>
    button.setAttribute('aria-pressed', String(checkpoints[i] === current)),
  );
}
movie.addEventListener('timeupdate', highlightChapter);
movie.addEventListener('seeked', highlightChapter);
fetch('./media/queue-run.json')
  .then((res) => (res.ok ? res.json() : null))
  .then((meta) => {
    checkpoints = (meta?.liveObservations || []).filter((point) =>
      ['drag', 'undo', 'move', 'reload'].includes(point.name),
    );
    showChapters();
  })
  .catch(() => {});
new MutationObserver(showChapters).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['lang'],
});
document.querySelectorAll('.mobile-nav a').forEach((link) =>
  link.addEventListener('click', () => {
    document.querySelector('.mobile-nav').open = false;
  }),
);
