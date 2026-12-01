<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

![ActLift 把能用的 React 交互移入另一款应用。图中颜色输入框将 #a1b2c3d4 传给新宿主。](docs/assets/readme-banner.zh-CN.png)

# ActLift

**在本地 React 应用里操作一次，提取这项交互的可编辑源码，再换一套数据重放。你能看到新应用收到的每一次回调。**

例如，你想把一个审稿队列的拖动排序移进另一个应用。拖动会改变顺序，撤销会把旧顺序传给宿主，刷新后还要恢复已保存的结果。ActLift 把队列组件、移动按钮、排序逻辑和 CSS 导出为独立的 Vite 项目。换掉卡片 ID 后，你可以单独安装它，逐步核对新宿主实际收到的顺序。

**[访问项目官网](https://xingchenyd.github.io/actlift/) · [下载 v0.1.0](https://github.com/xingchenyd/actlift/releases/tag/v0.1.0) · [项目接入指南](docs/GUIDE.md) · [English](README.md)**

## 换一个宿主，哪些行为保留下来了？

| 实际操作 | 独立宿主收到的结果 | 怎样发现迁移出错 |
| --- | --- | --- |
| 拖动卡片、撤销、再次移动、刷新 | 换成两张新卡片后，最终顺序为 `["ux-2","qa-7"]`。三次 `onOrder` 回调及刷新后恢复的顺序与原应用一致。 | 故意让撤销回传空数组，最后的画面和存储仍然正确。回调历史指出了中途出错的那一步。[通过报告](site/evidence/queue-pass.json) · [负对照](site/evidence/queue-negative.json) |
| 在 react-colorful 的 `HexColorInput` 填入 `#a1b2c3d4` | RGB 模式回传 `"#a1b2c3"`，RGBA 模式回传 `"#a1b2c3d4"`。两种模式均准确触发一次回调。 | 断开新宿主的回调后，两种模式仍显示正确的颜色。新宿主收到零次事件，两组验收都失败。[通过报告](site/evidence/upstream-pass.json) · [负对照](site/evidence/upstream-negative.json) |

队列是本仓库的参考示例。颜色输入框取自 MIT 许可的 react-colorful 5.8.2。提取的五个源码模块均与固定提交逐字节一致。[上游组件](https://github.com/omgovich/react-colorful/blob/65e8efe88a332b53fa14cf2e9d852238a79e24d2/src/components/HexColorInput.tsx) · [文件散列](examples/upstream/upstream.json)

## 快速体验

**在浏览器里直接试。** 移动队列中的卡片，观察新宿主收到的 ID。队列下方可以逐步对照原项目和提取包的运行记录。[打开在线队列](https://xingchenyd.github.io/actlift/#lab)

**本地运行成品。** 下载[独立可运行的队列源码包](https://github.com/xingchenyd/actlift/releases/download/v0.1.0/actlift-queue-0.1.0.zip)，解压后，在含有 `package.json` 的目录运行以下命令。

```sh
npm install
npm run dev
```

打开 Vite 打印的本地地址，移动卡片，点击 Undo，再刷新页面。在地址末尾加上 `?case=new-host` 可以切到第二组数据。修改 `inputs.json` 就能换成自己的卡片。

**自己跑一遍提取。** 准备 Node.js 22.12 或更高版本，从仓库安装依赖和 Chromium，再运行两个例子。两个命令都会做一次故意破坏的对照，核实验证器能认出错误版本。

```sh
git clone https://github.com/xingchenyd/actlift.git
cd actlift
npm ci
npx playwright-core install chromium
npm run demo
npm run upstream
```

**把 CLI 装到全局。** 如果准备在另一个仓库使用，可以直接安装 GitHub Release 里的固定版本。

```sh
npm install -g https://github.com/xingchenyd/actlift/releases/download/v0.1.0/actlift-0.1.0.tgz
npx --yes playwright-core@1.64.1 install chromium
actlift --help
```

已有 Chromium 时，可以把环境变量 `ACTLIFT_CHROMIUM_EXECUTABLE_PATH` 设为浏览器可执行文件的绝对路径。

## 接入自己的 React 项目

1. **准备开发入口。** 把 `window.__ACTLIFT_PROPS__` 提供的 JSON 属性传给现有组件。宿主把指定的回调名和实际参数记入 `window.__ACTLIFT_EVENTS__`。组件继续执行原来的交互逻辑。[颜色输入框的测试宿主](examples/upstream/donor-main.tsx)
2. **写出预期。** 配置入口文件、圈住交互区域的选择器、至少两组有实际差别的数据，以及你关心的显示值或回调。颜色示例同时核对输入框的可见值和完整的 `onChange` 参数。[可运行的配置](examples/upstream/contract.json)
3. **录制、提取、验证。** 在原项目中装好依赖，运行以下命令。导出目标要选在原项目源码根目录以外，并使用尚不存在的新目录。

```sh
actlift record actlift.json --out trace.json
actlift extract actlift.json --trace trace.json --out ../my-feature
npm install --prefix ../my-feature
actlift verify actlift.json --trace trace.json --capsule ../my-feature --out report.json
```

手动录制时，在弹出的 Chromium 中完成操作，回到终端按 Enter 结束。队列的录制轨迹捕获了拖动、撤销、再次移动和刷新。用这份轨迹重放，两组数据都在独立包中通过。[实际录制的动作](site/evidence/manual-trace.json) · [轨迹重放报告](site/evidence/manual-report.json)

需要重复执行同一套动作时，为 `record` 加上 `--actions actions.json`。任一数据变体验证失败，验证命令会返回非零退出码。[队列的四步重放动作](examples/queue/actions.json) · [接入指南](docs/GUIDE.md)

## 实现原理

| 阶段 | ActLift 做什么 |
| --- | --- |
| 录制 | 在本地开发入口给 JSX 节点加上来源标记。将浏览器动作和命中的源码位置记录到 `trace.json`。 |
| 提取 | 选出导出的组件，沿相对导入查找本地依赖，保留原始文件内容。独立工程含有可编辑的 React 宿主、测试输入、包依赖，以及记录了路径、SHA-256 和许可证的文件清单。 |
| 验证 | 用独立工程自己的依赖构建生产包。每组输入都在新的浏览器上下文运行。测试独立包时，原应用已停止。验证器逐步对照指定的页面状态、回调实参和存储。 |

在其他 React 应用中，可以直接导入 `source/` 下的组件。`host.jsx` 和 `host-contract.json` 展示了如何传入自己的数据，以及宿主怎样接收回调。

## 组件边界与可选 AI

队列示例的浏览器记录命中了 `QueueBoard` 和子组件 `MoveButton`，默认排序选中了整个队列。外部颜色输入框的 DOM 事件命中内部输入组件，而决定 RGB/RGBA 规则的是公开的 `HexColorInput`。该案例通过 `boundary.file` 和 `boundary.exportName` 显式指定了外层组件。你也可以查看候选后自行指定。[队列配置](examples/queue/actlift.json) · [颜色输入框配置](examples/upstream/contract.json)

需要按意图选组件时，可以给 `extract` 加上 `--ai --provider codex --intent "移动队列卡片并撤销"`。在一次真实的 Codex CLI 调用中，模型从两个候选里选中 `QueueBoard`，理由是整个队列负责排序、撤销以及向上层传回卡片 ID。ActLift 将候选名称、分数、动作种类和你填写的意图传给模型，再检查返回的组件是否在名单内。此外也支持兼容的 HTTP 服务。常规流程可以在本地完成，无需配置模型凭证。[模型的实际选择](site/evidence/advisor.json) · [模型配置](docs/GUIDE.md)

## 适用范围与许可

ActLift v0.1.0 面向能用 Vite 在本地运行的 React/TypeScript 组件，按完整模块追踪依赖。依赖路由、Context、服务端 API、自定义导入别名或特殊构建插件的组件，可能需要补一个开发适配层或调整边界。验证结论覆盖配置中确实执行的动作和观察项。

ActLift 使用 MIT 许可证。提取其他项目的源码时，其原有许可继续适用。[许可证](LICENSE) · [设计与相关工作](docs/DESIGN.zh-CN.md) · [贡献说明](CONTRIBUTING.md) · [反馈问题](https://github.com/xingchenyd/actlift/issues)
