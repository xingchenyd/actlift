// Regenerate the README figures from the evidence checked into this checkout.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const project = fileURLToPath(new URL('../', import.meta.url));
const assets = path.join(project, 'docs/assets');
const read = name => readFile(path.join(project, 'site/evidence', name + '.json'), 'utf8').then(JSON.parse);
const [queue, brokenQueue, manifest, colors, brokenColors] = await Promise.all(
  ['queue-pass', 'queue-negative', 'queue-manifest', 'upstream-pass', 'upstream-negative'].map(read),
);
const logo = (await readFile(path.join(project,'site/mark.svg'),'utf8'))
  .replace('<svg ', '<svg x="37" y="20" width="41" height="41" ');
const ink = '#151d39', muted = '#495673', teal = '#006f80', coral = '#a23840', pale = '#d8f5f7';
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const rect = (x, y, w, h, fill, r = 0, stroke = 'none') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`;
const line = (x1, y1, x2, y2, stroke = '#c9d1e4', width = 1) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}"/>`;
const text = (x, y, value, size = 20, color = ink, weight = 500, mono = false) =>
  `<text x="${x}" y="${y}" font-family="${mono ? 'Consolas, ui-monospace, monospace' : 'Arial, Microsoft YaHei, sans-serif'}" font-size="${size}" fill="${color}" font-weight="${weight}">${escape(value)}</text>`;
const svg = (w, h, title, description, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="title desc"><title id="title">${escape(title)}</title><desc id="desc">${escape(description)}</desc>${content}</svg>\n`;
const namedCase = (report, id) => report.cases.find(item => item.name === id);

function hero(zh) {
  const title = zh ? '把一个交互带进另一个应用' : 'Move a working React interaction';
  const grids = '<pattern id="p" width="23" height="23" patternUnits="userSpaceOnUse"><path d="M23 0H0v23" fill="none" stroke="#92b6fd" opacity=".15"/></pattern>';
  const grad = '<linearGradient id="g"><stop stop-color="#121730"/><stop offset=".6" stop-color="#1d2850"/><stop offset="1" stop-color="#29396d"/></linearGradient>';
  const label = zh ? '新宿主收到的回调' : 'RECEIVED BY THE NEW HOST';
  const target = namedCase(queue, 'new-host').capsule.events.at(-1);
  const payload = JSON.stringify(target.args[0]);
  return svg(970,242,'ActLift',title,
    '<defs>'+grids+grad+'</defs>'+rect(0,0,970,242,'url(#g)',16)+rect(480,0,490,242,'url(#p)',16)+logo+
    text(87,52,'REACT   /   TYPESCRIPT   /   VITE',17,'#aeeafa',600,true)+
    text(35,143,'ActLift',85,'#f4f7ff',750)+text(41,194,title,zh ? 27 : 26,'#e0e9ff',500)+
    '<g transform="rotate(-3 731 119)">'+rect(536,48,383,147,'#111a35',13,'#849adc')+
    rect(554,68,7,19,'#fe887a',3)+text(575,83,label,zh ? 17 : 15,'#c6d4f4',650)+
    text(559,123,target.name+'(ids)',26,'#91e6ff',650,true)+
    text(559,162,payload,25,'#ffffff',600,true)+'</g>');
}

function queueFigure(zh) {
  const good = namedCase(queue, 'editorial').donor;
  const broken = namedCase(brokenQueue, 'editorial').capsule;
  const title = zh ? '撤销时，回调发生了分歧' : 'Undo is where the callbacks diverge';
  const actions = zh ? ['拖动','撤销','再移动','刷新'] : ['Drag','Undo','Move again','Reload'];
  const newEvent = (steps,i) => {
    const countBefore = i ? steps[i-1].events.length : 0;
    const added = steps[i].events.slice(countBefore);
    return added.length ? added.map(item => JSON.stringify(item.args[0])).join(' · ') : '—';
  };
  const states = [good.before, ...good.steps.map(step => step.state)];
  assert.deepEqual(states, [broken.before, ...broken.steps.map(step => step.state)],
    'The queue comparison caption requires identical visible states');
  const milestones = zh ? ['起始','拖动','撤销','移动','刷新'] : ['Start','Drag','Undo','Move','Reload'];
  const times = [142,268,394,520,646];
  const ranks = [111,139,167];
  const lineColors = ['#007e91','#7555b0','#586484'];
  let body = rect(0,0,752,524,'#f4f7ff',14)+text(26,42,title,29,ink,700)+
    text(27,74,zh ? '卡片排名  ·  两边的可见顺序在每一步都相同' : 'Card positions  ·  Both screens show the same order at every step',17,muted);
  for (const [i, card] of good.before.titles.entries()) {
    const points = states.map((state, step) => [times[step], ranks[state.titles.indexOf(card)]]);
    body += text(28,ranks[i]+6,card,20,lineColors[i],700) +
      `<polyline points="${points.map(([x,y])=>x+','+y).join(' ')}" fill="none" stroke="${lineColors[i]}" stroke-width="3"/>`;
    for (const [x,y] of points) {
      body += `<circle cx="${x}" cy="${y}" r="5" fill="${lineColors[i]}" stroke="#f4f7ff" stroke-width="2"/>`;
    }
  }
  milestones.forEach((label,i)=>{body+=text(times[i]-13,195,label,16,muted,550);});
  body += line(26,211,725,211)+text(27,240,zh ? '当步新增的 onOrder 实参  ·  — 表示没有新调用' : 'New onOrder arguments  ·  A dash means no new call',17,muted)+
    text(29,273,zh?'操作':'ACTION',15,muted,700)+text(220,273,zh?'供体组件':'DONOR',15,teal,700)+
    text(485,273,zh?'故意损坏的提取包':'BROKEN EXPORT',15,coral,700);
  for (const [i, step] of good.steps.entries()) {
    const y = 288+44*i, left = newEvent(good.steps,i), right = newEvent(broken.steps,i);
    body+=rect(19,y-4,714,39,left===right ? '#ffffff' : '#ffe9e6',6)+
      text(29,y+22,String(step.step).padStart(2,'0'),16,muted,500,true)+text(65,y+22,actions[i],20,ink,650)+
      text(220,y+22,left,21,teal,600,true)+text(485,y+22,right,21,left===right ? ink : coral,700,true);
  }
  body+=line(25,472,725,472)+text(28,504,zh?'刷新后的画面相同':'Identical final screen',18,ink,650)+
    text(265,504,good.after.titles.join('   →   '),20,ink,500);
  return svg(752,524,title,'Observed card ranks and per-step callback arguments for the editorial data set.',body);
}

function moduleFigure(zh) {
  const title=zh?'哪部分源码带进了新宿主？':'Which source travels with the feature?';
  const chosen=path.basename(manifest.boundary.file);
  const deps=manifest.files.map(item=>path.basename(item.path)).filter(name=>name!==chosen);
  const contract=manifest.contract;
  let body=rect(0,0,752,372,'#171e3a',14)+text(26,43,title,29,'#f5f7ff',700)+
    text(26,76,zh?'选择的模块':'SELECTED MODULE',15,'#9edce7',700)+text(415,76,zh?'实际复制的本地导入':'LOCAL IMPORTS COPIED',15,'#9edce7',700)+
    rect(25,108,285,61,'#2f4072',8,'#738fc6')+text(39,146,chosen,25,'#ffffff',600,true)+
    line(310,139,362,139,'#7eb5d0',2)+line(362,108,362,202,'#7eb5d0',2);
  deps.forEach((name,i)=>{const y=107+47*i; body+=line(362,y,407,y,'#7eb5d0',2)+rect(407,y-17,294,35,'#243252',5)+text(426,y+8,name,21,'#e8f0ff',600,true);});
  body+=text(27,205,zh?'留在供体入口':'Stays in the donor',16,'#bcc8e1',550)+text(27,230,'main.tsx · HostStatus.tsx',18,'#d2daec',500,true)+
    line(25,249,724,249,'#495579')+text(26,282,zh?'新宿主的接口':'NEW HOST INTERFACE',16,'#8fe7ff',700)+
    text(26,315,'inputs.json  →  cards',21,'#f1f6ff',550,true)+
    text(26,347,contract.callbacks[0]+'(ids)  →  '+Object.values(contract.persist)[0]+'  →  '+Object.keys(contract.restore)[0],21,'#f1f6ff',550,true);
  return svg(752,372,title,'QueueBoard, its local dependencies, and the receiving host contract.',body);
}

function colorFigure(zh) {
  const title=zh?'同一次输入，两种颜色契约':'One edit, two color contracts';
  let body=rect(0,0,752,368,'#f4f7ff',14)+text(26,42,title,29,ink,700)+
    text(27,77,zh?'两边均填入':'Both hosts filled',19,muted)+text(227,77,'#a1b2c3d4',22,ink,650,true);
  colors.cases.forEach((row,i)=>{
    const x=22+i*359, data=row.capsule, broken=namedCase(brokenColors,row.name).capsule;
    body+=rect(x,102,342,241,'#ffffff',9,'#d0d7e7')+
      rect(x+16,122,13,22,data.events[0].args[0].slice(0,7),3)+text(x+40,141,row.name.toUpperCase(),24,ink,750,true)+
      text(x+16,176,zh?'初始显示 → 填入后':'Field before → after',16,muted,550)+
      text(x+16,201,data.before.display+' → '+data.after.display,19,ink,550,true)+
      line(x+16,218,x+326,218)+text(x+16,246,'onChange',17,teal,650,true)+text(x+16,277,JSON.stringify(data.events[0].args),23,ink,650,true)+
      text(x+16,320,(zh?'断开回调后的事件数  ':'Events after disconnect  ')+broken.events.length,17,coral,650);
  });
  return svg(752,368,title,'Input values and callback arguments from the independent color-input host.',body);
}

const browser = await chromium.launch({executablePath: process.env.ACTLIFT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROMIUM_EXECUTABLE_PATH});
try {
  const page=await browser.newPage({viewport:{width:970,height:242},deviceScaleFactor:2});
  for (const zh of [false,true]) {
    const lang=zh?'.zh-CN':'';
    const banner=hero(zh);
    await page.setContent('<style>html,body{margin:0;background:transparent}</style>'+banner);
    await page.screenshot({path:path.join(assets,'readme-banner'+lang+'.png'),omitBackground:true});
    for (const [name,draw] of [['queue-callbacks',queueFigure],['module-boundary',moduleFigure],['color-contracts',colorFigure]]) {
      await writeFile(path.join(assets,name+lang+'.svg'),draw(zh));
    }
  }
} finally { await browser.close(); }
