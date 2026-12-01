# 用 react-colorful 验证交互迁移

外部案例选择 react-colorful 5.8.2 的 `HexColorInput`。这个公开组件接收初始颜色、是否显示井号和是否支持透明通道，并通过 `onChange` 向宿主传出合法的颜色。固定版本是 Git 提交 `65e8efe88a332b53fa14cf2e9d852238a79e24d2`。[上游组件](https://github.com/omgovich/react-colorful/blob/65e8efe88a332b53fa14cf2e9d852238a79e24d2/src/components/HexColorInput.tsx) · [上游 MIT 许可证](https://github.com/omgovich/react-colorful/blob/65e8efe88a332b53fa14cf2e9d852238a79e24d2/LICENSE)

## 重现

依照项目 README 安装 ActLift 的依赖并配置 Chromium。在项目根目录运行以下命令。

```sh
npm run upstream
```

脚本在系统临时目录创建一对相互独立的供体与提取工程。它按锁定的提交下载清单中的文件，为每个文件核对 SHA-256，并在两边分别执行 npm 安装。流程会打印临时目录，成功后也会把轨迹和双边验证报告复制到当前工程的 `artifacts/upstream/`。下载上游源文件和首次安装 npm 依赖需要网络。只想准备供体并手工操作时，在同一目录运行 `node tests/upstream.mjs --prepare-only`。[验收脚本](../tests/upstream.mjs) · [固定文件清单](../examples/upstream/upstream.json)

## 原始代码与测试入口

供体验证工程使用上游的五个组件与依赖源码文件。公开入口 `src/components/HexColorInput.tsx` 定义十六进制格式，`src/components/common/ColorInput.tsx` 处理输入、验证和回调。余下的模块是 `src/utils/validate.ts`、`src/types.ts` 和 `src/hooks/useEventCallback.ts`。测试另下载上游 `src/utils/clamp.ts` 给供体旁边的预览标签使用，检查提取时能否排除与颜色输入无关的真实模块。脚本还逐字节核对独立包里的五个文件和上游许可证。[输入处理实现](https://github.com/omgovich/react-colorful/blob/65e8efe88a332b53fa14cf2e9d852238a79e24d2/src/components/common/ColorInput.tsx)

ActLift 新增的 Vite 宿主从浏览器注入的 JSON props 挂载原组件，把回调实参记入内存。组件的实际 DOM 输入框位于内部 `ColorInput`，而 `alpha`、`prefixed` 两项公开参数在外层 `HexColorInput` 处理。本例在配置中显式指定外层作为提取边界。它验证这一边界的源码闭包和运行行为，自动选择外层边界的能力需要其他用例覆盖。[测试宿主](../examples/upstream/donor-main.tsx) · [验证契约](../examples/upstream/contract.json)

## 两组输入

两组输入都在浏览器里一次填入 `#a1b2c3d4`。除页面显示值外，还逐项核对传给宿主的事件名、次数与完整参数。

| 设置 | 初始显示 | 期望最终显示 | 期望 `onChange` 实参 |
| --- | --- | --- | --- |
| RGB，隐藏井号 | `112233` | `a1b2c3` | `"#a1b2c3"` |
| RGBA，显示井号 | `#12345678` | `#a1b2c3d4` | `"#a1b2c3d4"` |

普通 RGB 只接收六位，回调仍带有井号。打开透明通道后组件保留八位，显示形式也随宿主选择而变化。两组用例各自在供体和独立包中运行。这次验收覆盖填入合法值和触发一次回调，其他键盘操作、无效输入的失焦恢复、输入法组合事件及其余颜色选择器不在此次实测范围。[重放动作](../examples/upstream/actions.json)

## 本次实测

2026-12-02 在 Windows、Node 22.17.0、React 19.2.8、Vite 8.0.16、Chromium 156.0.8078.4 上完成。两份独立安装的工程都位于系统临时目录。供体与静态构建的提取包在两组输入上的初值、终值及回调实参逐一吻合，得到两个不同的业务结果。供体已在运行提取包时关闭。五个源文件和 MIT 许可证的散列均与固定上游版本相符，独立包未包含供体预览使用的 `clamp` 或测试入口。

随后仅从新宿主的回调配置移除 `onChange`，保留同一输入组件、页面和操作。两种模式的最终显示仍与供体完全相同，供体每次触发一次事件，独立包收到零次。验证器将两例都判为失败，分别在填入动作后的 `step.1.events` 和全程的 `events` 指出同一个缺失回调。脚本核对负对照后恢复宿主配置，重新构建正常提取包。正向对比保存为 `artifacts/upstream/report.json`，负对照保存为 `artifacts/upstream/disconnected-callback.json`。
