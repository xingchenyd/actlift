<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

![ActLift takes a working React interaction into another app. A color input passes #a1b2c3d4 to its new host.](docs/assets/readme-banner.png)

# ActLift

**Record an interaction in a local React app. Extract its editable source. Replay it with another app’s data and see exactly what the new host receives.**

Take a review queue. A drag moves a card, Undo sends the old order back to the host, and a reload restores the saved order. ActLift exports the queue, its move button, ordering code, and CSS into a standalone Vite project. You can change the card IDs, install the export on its own, and inspect the callback arguments at every step.

**[Try the project website](https://xingchenyd.github.io/actlift/) · [Download v0.1.0](https://github.com/xingchenyd/actlift/releases/tag/v0.1.0) · [Integration guide](docs/GUIDE.md) · [简体中文](README.zh-CN.md)**

## See what survived the move

| Interaction | What the independent host received | What revealed a broken copy |
| --- | --- | --- |
| Move a card, undo it, move it again, reload | The new two-card host ended with `["ux-2","qa-7"]`. All three `onOrder` calls and the restored order matched the original. | Giving Undo an empty array still produced the correct final screen and saved order. The callback history exposed the faulty intermediate step. [Pass](site/evidence/queue-pass.json) · [Negative control](site/evidence/queue-negative.json) |
| Enter `#a1b2c3d4` into react-colorful’s `HexColorInput` | RGB mode sent `"#a1b2c3"`. RGBA mode sent `"#a1b2c3d4"`. Each host received one event per input. | Disconnecting the callback left both displayed colors correct. The independent host received zero events and both cases failed. [Pass](site/evidence/upstream-pass.json) · [Negative control](site/evidence/upstream-negative.json) |

The queue is this repository’s reference example. The color input is from the MIT-licensed react-colorful 5.8.2 release. Its five extracted source modules match the pinned upstream bytes. [Original component](https://github.com/omgovich/react-colorful/blob/65e8efe88a332b53fa14cf2e9d852238a79e24d2/src/components/HexColorInput.tsx) · [File hashes](examples/upstream/upstream.json)

## Quick start

**Try it in your browser.** Move a card in the live queue and watch the new host receive its IDs. The evidence viewer below the queue lets you inspect the original and exported runs side by side. [Open the live queue](https://xingchenyd.github.io/actlift/#lab)

**Run the finished example.** Download the [standalone queue source ZIP](https://github.com/xingchenyd/actlift/releases/download/v0.1.0/actlift-queue-0.1.0.zip). Unzip it and run the following commands in the directory containing `package.json`.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Move a card, click Undo, and reload. Append `?case=new-host` to open the second data set. Edit `inputs.json` to try your own cards.

**Reproduce the extraction.** Use Node.js 22.12 or newer. From a clone, the following commands install Chromium and exercise both examples. Each demo also deliberately breaks the new host or component and checks that verification catches the error.

```sh
git clone https://github.com/xingchenyd/actlift.git
cd actlift
npm ci
npx playwright-core install chromium
npm run demo
npm run upstream
```

**Install the CLI globally** from the versioned release asset if you want to work in another repository.

```sh
npm install -g https://github.com/xingchenyd/actlift/releases/download/v0.1.0/actlift-0.1.0.tgz
npx --yes playwright-core@1.64.1 install chromium
actlift --help
```

To use a Chromium installation you already have, set `ACTLIFT_CHROMIUM_EXECUTABLE_PATH` to the absolute path of its executable.

## Use it with your React project

1. **Connect a development entry.** Mount the existing component with JSON props supplied through `window.__ACTLIFT_PROPS__`. Have the host log the chosen callbacks and their arguments to `window.__ACTLIFT_EVENTS__`. Keep the component’s own behavior intact. [Color-input host](examples/upstream/donor-main.tsx)
2. **Describe the interaction.** Set the entry file, a selector around the feature, at least two meaningful input variants, and the expected visible value or callback. The color-input example uses an input value and the full `onChange` arguments. [Working configuration](examples/upstream/contract.json)
3. **Record, extract, and verify.** Run these commands from your donor project, with its dependencies installed. The output directory must be new and outside the donor source root.

```sh
actlift record actlift.json --out trace.json
actlift extract actlift.json --trace trace.json --out ../my-feature
npm install --prefix ../my-feature
actlift verify actlift.json --trace trace.json --capsule ../my-feature --out report.json
```

During interactive recording, perform the action in the Chromium window and press Enter in the terminal when finished. The queue recording captured a drag, Undo, another move, and a reload. Its exported package replayed successfully with both data sets. [Recorded browser actions](site/evidence/manual-trace.json) · [Replay report](site/evidence/manual-report.json)

For repeatable runs, pass an action file with `record --actions actions.json`. The verification command returns a failing exit code if a case fails. [Replayable actions](examples/queue/actions.json) · [Integration guide](docs/GUIDE.md)

## How it works

| Stage | What ActLift does |
| --- | --- |
| Record | Instruments JSX elements in the local development entry. Browser actions and source-location evidence are saved in `trace.json`. |
| Extract | Selects an exported component, follows its local imports and copies their original bytes. The generated project includes an editable React host, example inputs, package dependencies and a manifest of source paths, SHA-256 hashes and license files. |
| Verify | Builds the export with its own dependencies. It runs each input in fresh browser contexts, stops the donor before testing the export, and compares the configured DOM observations, callback arguments and storage throughout the interaction. |

You can embed the exported component from `source/` in another React application. The generated `host.jsx` and `host-contract.json` show how to supply its props and how the receiving app handles its callbacks.

## Component selection and AI

The queue exposes two observed candidates, `QueueBoard` and its child `MoveButton`. The default ranking selects the board. For the color field, the DOM event points to a private input helper. We explicitly select the public `HexColorInput` wrapper because it owns the RGB/RGBA options. You can make the same choice with `boundary.file` and `boundary.exportName`. [Queue configuration](examples/queue/actlift.json) · [Color-input configuration](examples/upstream/contract.json)

To choose by intent, add `--ai --provider codex --intent "Move a queue card and undo the change"` to `extract`. In a live Codex CLI run, the model chose `QueueBoard` from the two observed candidates to preserve reordering, Undo, and delivery of the card IDs. ActLift sends the candidate names and scores, action types, and your intent, then checks the returned component against the list. A compatible HTTP provider is also supported. The standard workflow runs locally without model credentials. [Recorded model choice](site/evidence/advisor.json) · [Model configuration](docs/GUIDE.md)

## Scope and license

ActLift v0.1.0 targets local React/TypeScript components that Vite can run. Extraction follows full module imports. Components that depend on a router, Context provider, server API, custom path alias or project-specific build transform may need a development adapter or a different boundary. Verification covers the actions and observations in your contract.

ActLift is distributed under the MIT license. Code extracted from a donor retains its original licensing terms. [License](LICENSE) · [Design and related work](docs/DESIGN.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [Issues](https://github.com/xingchenyd/actlift/issues)
