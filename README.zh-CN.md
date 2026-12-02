<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

![ActLift，把一个交互带进另一个应用。独立队列宿主实际收到卡片 ID ux-2、qa-7。](docs/assets/readme-banner.zh-CN.png)

# ActLift

**把一个 React 应用里能用的交互移进另一个应用，换掉数据，再检查它是否仍然做对同一件事。** ActLift 在 Chromium 中录制操作，导出原始组件和本地依赖，生成能独立安装的 Vite 项目。验证时，除了屏幕上的结果，还会比较新宿主收到的回调，以及刷新后恢复的状态。

**[立即操作在线队列](https://xingchenyd.github.io/actlift/#lab) · [翻看提取出的源码](https://xingchenyd.github.io/actlift/source/) · [下载 v0.1.0](https://github.com/xingchenyd/actlift/releases/tag/v0.1.0)**

[![两边都是真实 Chromium 页面，同步进行拖动、撤销、下移和刷新。只有故意改坏的导出包在撤销时发出了空数组。](site/media/queue-run.gif)](site/media/queue-run.gif)

*上图是负对照的浏览器实录。* Playwright 驱动两个真实 Chromium 页面，同步拖动、撤销、下移和刷新。左边是原应用，右边是故意改坏撤销回调的提取包。观察撤销那一步，两边的卡片一致，传回的 ID 却出现了分歧。[这次实录采集的页面与回调数据](site/media/queue-run.json) · [另一次正常重放的报告](site/evidence/manual-report.json) · [在线操作](https://xingchenyd.github.io/actlift/#lab)

[安装与复现](#安装与复现) · [接入自己的组件](#接入自己的组件) · [怎样读一份失败报告](#怎样读一份失败报告) · [AI 怎样选组件](#怎样确定组件边界) · [当前支持范围](#当前支持范围)

## 跟一张卡片走完整个迁移过程

队列里有三张卡片，依次是 **Layout、Copy、Proof**。把第一张拖到第二张之后，撤销，再点按钮移动一次。换到另一个宿主，两张新卡片连名字和 ID 都变了。同一套操作最终得到 `["ux-2","qa-7"]`。两边三次回调的顺序和参数相同，刷新后也都恢复了最后一次排序。[两组输入与预期](examples/queue/actlift.json) · [通过报告](site/evidence/queue-pass.json)

为什么要检查中间步骤？我们故意改坏提取包的撤销处理。卡片在画面上恢复原位，组件却向宿主发送 `onOrder([])`。下一次移动又写回了正确顺序，因此**最后的画面和保存的 ID 完全相同**。只有回头看撤销那一步，才能发现回调和当时写入的存储已经错了。

[![队列四步实测数据。撤销时，供体传回 a、b、c，故意损坏的导出包传回空数组。两边最后画面相同。](docs/assets/queue-callbacks.zh-CN.svg)](docs/assets/queue-callbacks.zh-CN.svg)

*这是从三卡片实验报告生成的数据图。* 沿一条线可以追踪该卡片在各步的排名，再横向看“撤销”一行，对照两种回调实参。原始 JSON 保留了截至该步的完整事件历史。[正确版本](site/evidence/queue-pass.json) · [故意损坏的版本](site/evidence/queue-negative.json)

## 最终能拿走哪些东西？

浏览器记录帮助 ActLift 选中 `QueueBoard.tsx`。沿着该组件的导入，还能找到移动按钮、排序函数和 CSS。原应用的状态面板和挂载入口留在原项目。到了新宿主，输入文件提供 `cards`，组件用 `onOrder(ids)` 交回新顺序，宿主把 ID 存起来，刷新时再作为 `initialOrder` 传回组件。

[![队列组件的三个本地依赖，以及接收卡片数据、保存和恢复排序的新宿主。](docs/assets/module-boundary.zh-CN.svg)](docs/assets/module-boundary.zh-CN.svg)

*这是根据导出清单绘制的组件与宿主接口示意图。* 源码导览可以逐个打开四个文件，核对各自的 SHA-256。[浏览四个模块](https://xingchenyd.github.io/actlift/source/) · [完整导出清单](site/evidence/queue-manifest.json)

| 导出目录里的文件 | 可以用来做什么 |
| --- | --- |
| `source/` | 编辑原始模块，或把选中的导出直接引入自己的 React 应用。相对路径得到保留。 |
| `inputs.json`、`host.jsx` | 换入自己的数据，用 `?case=名称` 选择变体，也可以查看生成的挂载代码。 |
| `host-contract.json` | 查看宿主接收哪些回调，哪些数据要持久化，刷新后恢复到哪个属性。 |
| `actlift.manifest.json`、`trace.json` | 检查选界依据、源码散列、依赖、许可证及警告，复核浏览器动作。验证命令另行写出结果报告。 |

## 安装与复现

**先运行导出的成品。** 下载[独立队列源码 ZIP](https://github.com/xingchenyd/actlift/releases/download/v0.1.0/actlift-queue-0.1.0.zip)，解压后，在含 `package.json` 的目录运行 `npm install`、`npm run dev`。打开 Vite 打印的地址，在末尾加 `?case=new-host` 切到另一套数据。也可以直接修改 `inputs.json` 并刷新。

**安装 CLI。** 准备 Node.js 22.12 或更新版本及 npm，并安装与发布包匹配的 Chromium。已有兼容浏览器时，可把 `ACTLIFT_CHROMIUM_EXECUTABLE_PATH` 指向浏览器可执行文件。

```sh
npm install -g https://github.com/xingchenyd/actlift/releases/download/v0.1.0/actlift-0.1.0.tgz
npx --yes playwright-core@1.64.1 install chromium
actlift --help
```

**从仓库重做实验。** `npm test` 检查实现。最后两个命令分别实际操作 Chromium、独立安装提取包、检查正常版本，然后故意破坏一处行为。各自脚本中预期出现的失败是负对照。

```sh
git clone https://github.com/xingchenyd/actlift.git
cd actlift
npm ci
npx playwright-core install chromium
npm test
npm run demo
npm run upstream
```

队列脚本会打印 `verified.json`、`negative.json` 的目录。外部颜色组件脚本先按固定提交下载源码并校验哈希，再把报告写到 `artifacts/upstream/`。全新的 Linux 运行环境可以用 `npx playwright-core install --with-deps chromium` 安装系统依赖。[队列验收脚本](tests/demo.mjs) · [外部组件验收脚本](tests/upstream.mjs)

## 接入自己的组件

### 1. 给真实组件一个可更换输入的开发入口

假设你的工程包含 `src/components/HexColorInput.tsx`。增加仅用于开发的入口 `src/actlift-entry.tsx`。下文把原应用称为“供体”。ActLift 会在供体挂载前注入当前变体的 JSON 属性。应在**宿主实际收到回调时**把参数记下来，这样导出前后比较的就是业务数据。

```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import { HexColorInput } from './components/HexColorInput';

const host = window as Window & {
  __ACTLIFT_PROPS__: React.ComponentProps<typeof HexColorInput>;
  __ACTLIFT_EVENTS__: Array<{ name: string; args: unknown[] }>;
};

createRoot(document.getElementById('root')!).render(
  <section data-feature>
    <HexColorInput {...host.__ACTLIFT_PROPS__}
      onChange={color => host.__ACTLIFT_EVENTS__.push({ name: 'onChange', args: [color] })} />
  </section>
);
```

如果原宿主本来就会存储值，在原有处理旁增加记录即可。队列示例的入口展示了如何保留 localStorage 写入和刷新恢复。[真实颜色组件的入口](examples/upstream/donor-main.tsx) · [队列宿主](examples/queue/src/main.tsx)

### 2. 写清楚接收方应该看到什么

把下面的 `actlift.json` 放在供体 `package.json` 旁边。两组输入将接收同一次编辑。第一组显示六位颜色并隐藏井号，第二组保留透明通道并显示井号。还需要核对宿主是否收到对应的 `onChange` 参数。

```json
{
  "name": "hex-color-input",
  "entry": "src/actlift-entry.tsx",
  "root": "[data-feature]",
  "capsuleRoot": "[data-actlift-host]",
  "boundary": { "file": "src/components/HexColorInput.tsx", "exportName": "HexColorInput" },
  "callbacks": ["onChange"],
  "observations": [{ "name": "display", "selector": "input", "read": "value" }],
  "variants": [
    {
      "name": "rgb", "props": { "color": "#112233", "alpha": false, "prefixed": false },
      "expect": { "display": "a1b2c3" },
      "expectEvents": [{ "name": "onChange", "args": ["#a1b2c3"] }]
    },
    {
      "name": "rgba", "props": { "color": "#12345678", "alpha": true, "prefixed": true },
      "expect": { "display": "#a1b2c3d4" },
      "expectEvents": [{ "name": "onChange", "args": ["#a1b2c3d4"] }]
    }
  ]
}
```

### 3. 录制、导出、独立验证

先安装原项目的依赖，再在原项目目录执行下面的命令。对于上面这份颜色契约，请选中输入框全部内容，**一次粘贴** `#a1b2c3d4`，最后回终端按 Enter。逐字输入会经过其他合法颜色，可能触发额外回调。

```sh
actlift record actlift.json --out ../trace.json
actlift extract actlift.json --trace ../trace.json --out ../my-feature
npm install --prefix ../my-feature
actlift verify actlift.json --trace ../trace.json --capsule ../my-feature --out ../report.json
npm run dev --prefix ../my-feature
```

导出目标须为供体源码根目录之外的新目录。需要固定重放时，把下面的动作存为 `actions.json`，给 `record` 加上 `--actions actions.json`。上面的入口、契约和下面的动作都已原样放进新供体运行，两种颜色模式在独立安装后均通过。[示例代码哈希与浏览器实测](site/evidence/readme-example.json) · [完整接入指南](docs/GUIDE.md)

```json
[
  { "type": "fill", "selector": "input", "value": "#a1b2c3d4" }
]
```

## 一个真实开源组件验证了什么？

颜色输入框来自 **react-colorful 5.8.2** 的固定提交 `65e8efe`。提取包中的五个源码文件和 MIT 许可证与上游逐字节一致。供体入口还引入了预览区的透明度辅助函数，提取包中没有这个无关模块和测试入口。

[![颜色输入框实测。RGB 回传 #a1b2c3，RGBA 回传 #a1b2c3d4。断开新宿主的回调，两种模式都收到零次事件。](docs/assets/color-contracts.zh-CN.svg)](docs/assets/color-contracts.zh-CN.svg)

*这是从两组独立宿主运行报告生成的数据图。* 故意断开 `onChange` 后，输入框的最终值依然正确，但每组原本都有的一次回调都消失了，验证器拒绝两组结果。[上游源码](https://github.com/omgovich/react-colorful/blob/65e8efe88a332b53fa14cf2e9d852238a79e24d2/src/components/HexColorInput.tsx) · [文件散列](examples/upstream/upstream.json) · [通过报告](site/evidence/upstream-pass.json) · [断开回调的报告](site/evidence/upstream-negative.json)

## 怎样读一份失败报告

1. 在 `cases[]` 找到失败的输入，先看**第一个出现差异的步骤**。队列负对照的 `step.2.events` 记录了撤销时误发的 `[]`，`step.2.storage` 显示这个错误已经写进宿主存储。
2. 对看 `donor.steps[i]` 和 `capsule.steps[i]`。其中 `state` 保存配置中指定的页面状态，`events` 保存截至当步的有序事件历史。同一错误可能因此继续出现在后面几步的记录里。
3. 单独检查 `sourceDrift` 和 `warnings`。源码散列发生变化，即使行为通过也会留下记录。反过来，上游源码字节完全相同，宿主回调仍然可能漏接，颜色输入框的负对照就演示了这种情况。

验证器使用提取工程自己安装的 Vite 进行构建，每组输入使用干净的浏览器上下文。运行独立包前，供体已停止。每个用例还需要写明具体的预期结果，并实际见证一项变化。任一用例失败，`verify` 返回非零退出码。[原始失败记录](site/evidence/queue-negative.json) · [验证器源码](src/verify.mjs)

## 怎样确定组件边界

| 选择方式 | 实际例子 |
| --- | --- |
| 根据录制自动选择 | 本地 Vite 插件给 JSX 节点加上源码位置标记。这次录制里，队列得 **48** 分，移动按钮得 **10** 分。分数来自事件命中的节点及其祖先。[原始轨迹](site/evidence/queue-trace.json) · [最终选界](site/evidence/queue-manifest.json) |
| 让 AI 按操作意图选择 | 一次真实的 Codex CLI 调用从这两个候选里选中 `QueueBoard`，理由是整个队列负责排序、撤销和传回 ID。若配置未固定边界，可给 `extract` 加上 `--ai --provider codex --intent "移动卡片并撤销"`。[模型选择记录](site/evidence/advisor.json) |
| 显式选择公开组件 | 颜色字段的 DOM 事件命中内部 `ColorInput`。决定 RGB/RGBA 规则的是外层公开的 `HexColorInput`，因此该示例在契约里指定了文件和导出名。[外部组件清单](site/evidence/upstream-manifest.json) |

常规流程可以在本地运行，无需模型账户。启用 AI 后，候选名称、分数、动作种类和意图会传给模型。CLI 检查返回的导出是否在候选名单里。显式配置的边界优先，也可以配置兼容的 HTTP 模型服务。[模型接入](docs/GUIDE.md) · [选择器源码](src/advisor.mjs)

## 当前支持范围

| 适合验证什么 | 需要留意的条件 |
| --- | --- |
| React、TypeScript、本地模块 | 本地 Vite 预览使用默认构建流程。项目别名、插件、全局样式、路由、Context 和外部服务可能需要额外适配。计算生成的模块导入路径也要单独处理。 |
| 能定位到 DOM 的动作 | 支持点击、填写、按键、原生 HTML 拖放和刷新。按位置录制可以跨不同 ID 操作“第一张卡片”。自由画布轨迹、跨 iframe 流程和任意指针路径需要其他录制方式。 |
| JSON 输入和可观察的效果 | 明确哪些页面值、回调参数和存储项重要。通过结论覆盖这些数据和动作。像素一致性、性能、其他分支和实际生产环境仍需各自验证。 |

ActLift 使用 MIT 许可证。提取其他项目的源码时，原有许可证继续适用。[设计与相关工作](docs/DESIGN.zh-CN.md) · [数据图生成脚本](scripts/render-readme.mjs) · [参与贡献](CONTRIBUTING.md) · [许可证](LICENSE) · [反馈问题](https://github.com/xingchenyd/actlift/issues)
