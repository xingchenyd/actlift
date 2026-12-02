<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

![ActLift. Move a working React interaction. The independent queue host received ux-2, qa-7.](docs/assets/readme-banner.png)

# ActLift

**Take a feature you can operate in one React app, give it another app’s data, and check that it still behaves the same.** ActLift records the interaction in Chromium, exports the original component and its local dependencies, and builds an independent Vite project. Its verifier compares the UI, the calls the new host received, and the state that survived a reload.

**[Try the live queue](https://xingchenyd.github.io/actlift/#lab) · [Explore the extracted source](https://xingchenyd.github.io/actlift/source/) · [Download v0.1.0](https://github.com/xingchenyd/actlift/releases/tag/v0.1.0)**

[![Two live Chromium views. The donor and the deliberately broken export drag, undo, move down and reload. Undo sends an empty array only on the exported side.](site/media/queue-run.gif)](site/media/queue-run.gif)

*Browser recording of the negative control.* Playwright drove two real Chromium views through drag, Undo, move down, and reload. The donor is on the left. The exported copy on the right deliberately sends an empty array during Undo. Watch the cards agree while the callbacks diverge. [Observations captured for this recording](site/media/queue-run.json) · [Separate passing replay](site/evidence/manual-report.json) · [Live queue](https://xingchenyd.github.io/actlift/#lab)

[Install](#install-and-reproduce) · [Connect your own component](#connect-your-own-component) · [Read a failed run](#read-a-failed-run) · [AI and boundaries](#how-component-selection-works) · [Supported inputs](#what-v010-covers)

## Follow one card across the boundary

Consider a queue with three cards, **Layout**, **Copy**, and **Proof**. Drag the first below the second, undo it, then move it again using the button. In a second host the cards have different names and IDs. The same trace now ends with `["ux-2","qa-7"]`. Both hosts receive all three order changes, and both restore the last order after a reload. [Two data sets and expected results](examples/queue/actlift.json) · [Passing report](site/evidence/queue-pass.json)

Why check the intermediate calls? We deliberately changed the exported Undo handler to call `onOrder([])` after restoring the visible row order. The next move writes a valid order again. By the time the page reloads, **the final screen and stored IDs agree with the donor**. Only the earlier callback and storage history show when the export broke.

[![Four-step data figure. On Undo, the donor emitted a,b,c and the broken export emitted an empty array. The other actions ended with the same screen.](docs/assets/queue-callbacks.svg)](docs/assets/queue-callbacks.svg)

*Data figure generated from the editorial run.* Follow a card’s line to see its position at each step. Read across the Undo row to see the two callback payloads. The raw report keeps the cumulative event history. [Passing run](site/evidence/queue-pass.json) · [Deliberately broken run](site/evidence/queue-negative.json)

## What you can take into another app

For the queue, ActLift selected `QueueBoard.tsx` and followed its imports to a move button, an ordering helper, and CSS. The original app’s status panel and mount code stayed behind. In the new host, the input fixture supplies `cards`, the component calls `onOrder(ids)`, and the host persists those IDs for use as `initialOrder` after reload.

[![Diagram of QueueBoard, its three local imports and its receiving host.](docs/assets/module-boundary.svg)](docs/assets/module-boundary.svg)

*Source and host diagram derived from the export manifest.* The source explorer opens the four files and their SHA-256 hashes. [Browse the four modules](https://xingchenyd.github.io/actlift/source/) · [Queue manifest](site/evidence/queue-manifest.json)

| In the exported directory | What to do with it |
| --- | --- |
| `source/` | Edit the copied files or import the selected export in your own React app. Relative paths are preserved. |
| `inputs.json` and `host.jsx` | Change fixture data, select a variant with `?case=name`, or inspect the generated mounting code. |
| `host-contract.json` | Inspect the callback names and any storage or restoration mappings supplied by the host. |
| `actlift.manifest.json` and `trace.json` | Inspect the boundary decision, source hashes, dependencies, licenses, warnings and recorded actions. Verification writes a separate JSON report. |

## Install and reproduce

**Try the independent export first.** Download the [queue source ZIP](https://github.com/xingchenyd/actlift/releases/download/v0.1.0/actlift-queue-0.1.0.zip). In the extracted directory containing `package.json`, run `npm install`, then `npm run dev`. Open the URL Vite prints. Append `?case=new-host` to try the alternate data set, or edit `inputs.json` and reload.

**Install the CLI** with Node.js 22.12 or newer and npm. Install the matching Chromium version, or point `ACTLIFT_CHROMIUM_EXECUTABLE_PATH` at a compatible browser executable.

```sh
npm install -g https://github.com/xingchenyd/actlift/releases/download/v0.1.0/actlift-0.1.0.tgz
npx --yes playwright-core@1.64.1 install chromium
actlift --help
```

**Reproduce the published cases** from a checkout. `npm test` covers the implementation. The next two commands each drive Chromium, install an exported project, check the passing run, and deliberately break one behavior. The expected failures inside these commands are the negative controls.

```sh
git clone https://github.com/xingchenyd/actlift.git
cd actlift
npm ci
npx playwright-core install chromium
npm test
npm run demo
npm run upstream
```

The queue script prints the directory containing `verified.json` and `negative.json`. The external color-input script downloads a pinned version, checks every source hash, and writes its reports under `artifacts/upstream/`. On fresh Linux runners, install system dependencies with `npx playwright-core install --with-deps chromium`. [Queue runner](tests/demo.mjs) · [External runner](tests/upstream.mjs)

## Connect your own component

### 1. Mount the real component with replaceable data

Suppose your project contains a color input at `src/components/HexColorInput.tsx`. Add a development-only entry such as `src/actlift-entry.tsx`. The donor is the original application. Its entry receives the current variant’s JSON props before React mounts. Log a callback **when the host receives it** to capture its actual payload.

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

If your app normally saves the value, keep that existing behavior alongside logging. The queue’s host shows the corresponding localStorage write and restore. [Real color-input entry](examples/upstream/donor-main.tsx) · [Queue host](examples/queue/src/main.tsx)

### 2. Tell the verifier what the receiving app should observe

Save this `actlift.json` next to the donor’s `package.json`. Both variants will receive the same edit. The first accepts six hex digits and hides the leading hash. The second preserves the alpha channel and displays the hash. A screenshot alone cannot tell whether the host received either value.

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

### 3. Record, extract and verify

Install the donor’s dependencies. From its directory, run the commands below. For this exact color contract, paste `#a1b2c3d4` over the entire field in one edit, then return to the terminal and press Enter. Typing character by character can produce extra valid intermediate colors and callbacks.

```sh
actlift record actlift.json --out ../trace.json
actlift extract actlift.json --trace ../trace.json --out ../my-feature
npm install --prefix ../my-feature
actlift verify actlift.json --trace ../trace.json --capsule ../my-feature --out ../report.json
npm run dev --prefix ../my-feature
```

Choose a new export directory outside the donor’s source root. For a deterministic recording, save the following as `actions.json` and add `--actions actions.json` to `record`. We ran these three code blocks in a fresh donor and checked both color modes after a separate install. [Exact snippet hashes and browser results](site/evidence/readme-example.json) · [Full integration guide](docs/GUIDE.md)

```json
[
  { "type": "fill", "selector": "input", "value": "#a1b2c3d4" }
]
```

## What an external component demonstrated

The external fixture uses **react-colorful 5.8.2** at commit `65e8efe`. Five source modules and the MIT license were retained byte-for-byte. The test donor also imported an unrelated opacity helper for a preview label. That helper and the test entry stayed out of the export.

[![Color-input data figure. RGB returned #a1b2c3. RGBA returned #a1b2c3d4. Disconnecting the host produced zero events in both modes.](docs/assets/color-contracts.svg)](docs/assets/color-contracts.svg)

*Data figure from both independent-host variants.* Disconnecting `onChange` leaves the final field value intact but removes the one event per variant. Both cases fail. [Original source](https://github.com/omgovich/react-colorful/blob/65e8efe88a332b53fa14cf2e9d852238a79e24d2/src/components/HexColorInput.tsx) · [File hashes](examples/upstream/upstream.json) · [Passing run](site/evidence/upstream-pass.json) · [Disconnected callback](site/evidence/upstream-negative.json)

## Read a failed run

1. Open the failed item in `cases[]` and look for the **first differing step**. In the queue negative control, `step.2.events` captures Undo sending `[]`. `step.2.storage` shows the empty order reaching the host’s storage.
2. Compare `donor.steps[i]` and `capsule.steps[i]`. The `state` field holds your DOM observations. `events` is the ordered history up to that step. Later steps can therefore flag the same earlier bad call.
3. Inspect `sourceDrift` and `warnings` separately. A changed digest is reported even when observed behavior passes. A host callback can also disconnect while every original source byte remains intact, as the color-input experiment demonstrates.

The verifier builds the export using its own installed Vite. It runs each input in a fresh browser context and stops the donor before opening the built export. A case also needs a concrete expected outcome and an observable change. A failed case makes `verify` exit with a nonzero status. [Failure details](site/evidence/queue-negative.json) · [Verifier implementation](src/verify.mjs)

## How component selection works

| Selection | Example and evidence |
| --- | --- |
| Observed source | A local Vite plugin marks JSX DOM nodes with source locations. In the queue trace, the board scored **48**, the move button **10**. These scores reflect observed elements and ancestors. [Trace](site/evidence/queue-trace.json) · [Selected export](site/evidence/queue-manifest.json) |
| By intent with AI | A real Codex CLI call chose `QueueBoard` from those two candidates for the intent of reordering, Undo and delivering card IDs. Add `--ai --provider codex --intent "Move a queue card and undo it"` to an extract command using an unpinned boundary. [Recorded model decision](site/evidence/advisor.json) |
| Explicit public boundary | The color field’s event reaches an internal `ColorInput` DOM node. The public `HexColorInput` owns the RGB and alpha behavior, so that fixture names its file and export in the contract. [Upstream manifest](site/evidence/upstream-manifest.json) |

The default workflow runs locally without a model account. Optional AI receives the candidate names and scores, action types and intent; the CLI checks its returned export against the candidate set. An explicit boundary takes precedence. A compatible HTTP provider can also be configured. [Provider setup](docs/GUIDE.md) · [Advisor source](src/advisor.mjs)

## What v0.1.0 covers

| Bring to the experiment | Current boundary |
| --- | --- |
| React + TypeScript and local imports | The local Vite preview uses its default build pipeline. Project-specific aliases, plugins, global styles, routers, Context and external services may need an adapter. Computed module imports require attention. |
| A DOM-targeted interaction | Click, fill, key press, native HTML drag-and-drop and reload can be replayed. Position targeting can follow “the first card” across changed IDs. Canvas strokes, cross-frame flows, and arbitrary pointer paths need different capture. |
| JSON input and observable effects | Declare the DOM values, callback arguments or storage entries that matter. A pass covers those inputs and actions. Pixel fidelity, timing, unrelated branches and arbitrary production hosts require their own checks. |

ActLift is MIT licensed. Donor source keeps its original license. [Design and prior work](docs/DESIGN.zh-CN.md) · [Figure generator](scripts/render-readme.mjs) · [Contributing](CONTRIBUTING.md) · [License](LICENSE) · [Issues](https://github.com/xingchenyd/actlift/issues)
