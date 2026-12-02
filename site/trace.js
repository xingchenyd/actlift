/* Displays recorded snapshots. Curve separation encodes accumulated event inequality;
   it is a schematic, not a timing or performance measurement. */
(() => {
  'use strict';
  const studio = document.getElementById('trace');
  const plot = document.getElementById('trajectory');
  const steps = document.getElementById('trace-steps');
  const details = document.getElementById('trace-reading');
  const play = document.getElementById('trace-play');
  const en = () => document.documentElement.lang === 'en';
  const label = (zh, eng) => (en() ? eng : zh);
  const captions = [
    ['拖放', 'Drag'],
    ['撤销', 'Undo'],
    ['下移', 'Move'],
    ['刷新', 'Reload'],
  ];
  const x = [29, 146, 291, 432, 570];
  const upper = [156, 129, 103, 88, 70];
  let data,
    selected = 1,
    timer,
    started = false;
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const svg = (name, attrs, parent = plot) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    parent.append(node);
    return node;
  };
  function pathFor(ys, offset = 0) {
    let d = 'M' + x[0] + ',' + (ys[0] + offset);
    for (let i = 1; i < x.length; i++) {
      const bend = (x[i] - x[i - 1]) * 0.47;
      d +=
        ' C' +
        (x[i - 1] + bend) +
        ',' +
        (ys[i - 1] + offset) +
        ' ' +
        (x[i] - bend) +
        ',' +
        (ys[i] + offset) +
        ' ' +
        x[i] +
        ',' +
        (ys[i] + offset);
    }
    return d;
  }
  function drawPlot() {
    plot.replaceChildren();
    const defs = svg('defs', {});
    const glow = svg(
      'filter',
      { id: 'wire-glow', x: '-18%', y: '-60%', width: '140%', height: '230%' },
      defs,
    );
    svg('feGaussianBlur', { stdDeviation: '5' }, glow);
    const source = svg(
      'linearGradient',
      { id: 'source-wire', x1: '0%', x2: '100%', y1: '80%', y2: '0%' },
      defs,
    );
    [
      ['0%', '#5480ff'],
      ['35%', '#73b8ff'],
      ['70%', '#77eafe'],
      ['100%', '#acfff2'],
    ].forEach(([offset, color]) => svg('stop', { offset, 'stop-color': color }, source));
    const capsule = svg(
      'linearGradient',
      { id: 'capsule-wire', x1: '0%', x2: '100%', y1: '0%', y2: '0%' },
      defs,
    );
    [
      ['0%', '#85bdff'],
      ['22%', '#96befe'],
      ['46%', '#dfabbc'],
      ['70%', '#ff977f'],
      ['100%', '#ffbaa2'],
    ].forEach(([offset, color]) => svg('stop', { offset, 'stop-color': color }, capsule));
    const plane = svg('g', { stroke: '#8ea9de', 'stroke-width': '.65', opacity: '.19' });
    for (let i = -9; i <= 13; i++)
      svg('path', { d: 'M' + i * 63 + ',206 L' + (170 + i * 43) + ',43' }, plane);
    [57, 68, 82, 99, 120, 146, 176, 205].forEach((y) =>
      svg('path', { d: 'M0,' + y + 'H640' }, plane),
    );
    const lower = [
      upper[0],
      ...data.donor.steps.map((step, i) =>
        equal(step.events, data.capsule.steps[i].events) ? upper[i + 1] : 158 - i * 4,
      ),
    ];
    const makeRail = (ys, paint, phase) => {
      const d = pathFor(ys);
      svg('path', {
        d,
        fill: 'none',
        stroke: paint,
        'stroke-width': 10,
        opacity: '.5',
        filter: 'url(#wire-glow)',
      });
      for (let n = 0; n < 14; n++) {
        const offset = (n - 6.5) * 1.45;
        const contours = ys.map(
          (y, i) => y + offset * (0.22 + 0.9 * Math.sin((i + phase) * 0.53) ** 2),
        );
        svg('path', {
          d: pathFor(contours),
          fill: 'none',
          stroke: paint,
          'stroke-width': n === 6 ? 2 : '.65',
          opacity: n === 6 ? 1 : 0.46,
        });
      }
      svg('path', { d, fill: 'none', stroke: paint, 'stroke-width': 2.4 });
      svg('path', {
        d,
        fill: 'none',
        stroke: '#f7ffff',
        'stroke-width': 1.2,
        'stroke-dasharray': '5 73',
        opacity: '.8',
        class: 'flow',
      });
    };
    makeRail(lower, 'url(#capsule-wire)', 2);
    makeRail(upper, 'url(#source-wire)', 1);
    for (let i = 1; i <= 4; i++) {
      const current = i === selected + 1;
      const diverged = !equal(data.donor.steps[i - 1].events, data.capsule.steps[i - 1].events);
      if (current) {
        svg('line', {
          x1: x[i],
          x2: x[i],
          y1: 28,
          y2: 187,
          stroke: '#c4d8f5',
          'stroke-width': 1,
          'stroke-dasharray': '2 5',
          opacity: '.67',
        });
        const chip = svg('g', {});
        svg(
          'rect',
          {
            x: x[i] - 15,
            y: 21,
            width: 30,
            height: 15,
            rx: 3,
            fill: '#303d59',
            stroke: '#687c9c',
            'stroke-width': '.7',
          },
          chip,
        );
        svg(
          'text',
          {
            x: x[i],
            y: 31.7,
            fill: '#e0ebff',
            'font-family': 'monospace',
            'font-size': 9,
            'text-anchor': 'middle',
          },
          chip,
        ).textContent = '0' + i;
      }
      const dot = (y, color) => {
        if (current)
          svg('circle', {
            cx: x[i],
            cy: y,
            r: 8.5,
            fill: 'none',
            stroke: color,
            'stroke-width': 1,
            opacity: '.9',
            class: 'current-ring',
          });
        svg('circle', {
          cx: x[i],
          cy: y,
          r: current ? 3.7 : 2.3,
          fill: current ? '#edfaff' : '#111d32',
          stroke: color,
          'stroke-width': 1.72,
        });
      };
      if (diverged) dot(lower[i], '#ff9d8b');
      dot(upper[i], '#90ffed');
      const hit = svg('rect', {
        x: x[i] - 40,
        y: 36,
        width: 80,
        height: 150,
        fill: 'transparent',
        class: 'trace-node',
      });
      hit.addEventListener('click', () => choose(i - 1));
    }
    svg('text', {
      x: 583,
      y: upper[4] + 3,
      fill: '#a5f7ea',
      'font-size': 10,
      'letter-spacing': '.5',
      'font-family': 'monospace',
    }).textContent = 'SOURCE';
    svg('text', {
      x: 583,
      y: lower[4] + 3,
      fill: '#ffaf9c',
      'font-size': 10,
      'letter-spacing': '.5',
      'font-family': 'monospace',
    }).textContent = 'EXPORT';
  }
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function side(title, snapshot, altered) {
    const block = node('div', undefined, 'trace-side' + (altered ? ' altered' : ''));
    block.append(node('div', title, 'trace-k'));
    const list = node('div', undefined, 'queue-list');
    for (const title of snapshot.state.titles) list.append(node('span', title));
    block.append(list);
    const event = snapshot.events.at(-1);
    block.append(
      node(
        'code',
        event
          ? event.name + '(' + event.args.map((arg) => JSON.stringify(arg)).join(',') + ')'
          : '—',
      ),
    );
    return block;
  }
  function controls() {
    play.setAttribute(
      'aria-label',
      timer ? label('暂停播放', 'Pause playback') : label('播放轨迹', 'Play trace'),
    );
    play.setAttribute('title', play.getAttribute('aria-label'));
    play.setAttribute('aria-pressed', String(Boolean(timer)));
    play.firstElementChild.className = timer ? 'pause' : 'play';
    studio.classList.toggle('playing', Boolean(timer));
  }
  function render() {
    if (!data) return;
    controls();
    for (const [i, button] of [...steps.children].entries()) {
      button.lastElementChild.textContent = label(...captions[i]);
      button.setAttribute('aria-pressed', String(i === selected));
    }
    drawPlot();
    const donor = data.donor.steps[selected],
      out = data.capsule.steps[selected];
    const currentDiff = !equal(donor.events.at(-1), out.events.at(-1));
    const historyDiff = !equal(donor.events, out.events);
    const summary = node('div', undefined, 'trace-summary');
    summary.append(
      node(
        'b',
        historyDiff
          ? currentDiff
            ? label('当前回调不同', 'Different callback')
            : label('历史回调仍有差异', 'Earlier callback differs')
          : label('两端回调一致', 'Callbacks match'),
      ),
    );
    summary.append(
      node(
        'span',
        equal(donor.state, out.state)
          ? label('相同的卡片顺序', 'Identical card order')
          : label('不同的卡片顺序', 'Different card order'),
      ),
    );
    const pair = node('div', undefined, 'trace-result');
    pair.append(
      side(label('源应用 · 最近回调', 'SOURCE · Last callback'), donor, false),
      side(label('导出物 · 最近回调', 'EXPORT · Last callback'), out, currentDiff),
    );
    details.replaceChildren(summary, pair);
    studio.dataset.step = String(selected + 1);
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
    controls();
  }
  function choose(index) {
    stop();
    started = true;
    selected = Math.max(0, Math.min(3, index));
    render();
  }
  function toggle() {
    if (!data) return;
    if (timer) {
      stop();
      return;
    }
    if (!started || selected === 3) selected = 0;
    started = true;
    timer = setInterval(() => {
      selected++;
      if (selected >= 3) {
        selected = 3;
        stop();
      }
      render();
    }, 1750);
    render();
  }
  studio.addEventListener('keydown', (event) => {
    if (!data || event.altKey || event.ctrlKey || event.metaKey) return;
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      choose(
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? 3
            : selected + (event.key === 'ArrowRight' ? 1 : -1),
      );
      if (event.target.closest('#trace-steps'))
        steps.children[selected].focus({ preventScroll: true });
    } else if (event.code === 'Space' && !event.target.closest('button,a')) {
      event.preventDefault();
      toggle();
    }
  });
  play.addEventListener('click', toggle);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  new MutationObserver(render).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
  fetch('./evidence/queue-negative.json')
    .then((response) => {
      if (!response.ok) throw Error();
      return response.json();
    })
    .then((report) => {
      data = report.cases.find((item) => item.name === 'editorial');
      if (!data || data.donor.steps.length !== 4 || data.capsule.steps.length !== 4) throw Error();
      data.donor.steps.forEach((step, i) => {
        const button = node('button');
        button.type = 'button';
        button.append(node('b', '0' + step.step), node('span'));
        button.addEventListener('click', () => choose(i));
        steps.append(button);
      });
      play.disabled = false;
      render();
    })
    .catch(() => {
      details.textContent = label(
        '报告加载失败，可打开上方 JSON。',
        'Couldn’t load this trace. Open the JSON above.',
      );
    });
})();
